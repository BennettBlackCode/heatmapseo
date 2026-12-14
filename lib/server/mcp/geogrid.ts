/**
 * Geo-grid scans for agents.
 *
 * A scan an agent asks for is run the way a repeating scan is: on the server,
 * in DataForSEO's queued mode, by lib/server/scheduler.ts. `run_geogrid` only
 * writes the scan and its points; one scheduler tick is run straight away so
 * they are sent without waiting for the cron, and the cron (or the next
 * `get_scan`) collects the answers a few minutes later.
 *
 * A scan reads the Google Maps list. With `localPack` each keyword also gets a scan of
 * the 3-pack on Google Search (DataForSEO Local Finder, top 10), at the same price.
 * `center` moves the grid off the business, for example onto a town it wants to win. get_scan ends with
 * the deterministic Top Priority plan from tools/geogrid/priority.ts, and sends the
 * heatmap itself as a PNG (lib/server/heatmap-png.ts) so the agent sees the map.
 */
import { z } from "zod";
import { activePoints, competitorStats, depthFor, describeGrid, estimateCost, estimateRun, fmtUsd, GRID_SIZES, gridLabel, latticePoints, ranksOf, scanMetrics, serpsPerPoint, USD_PER_SERP_QUEUED } from "@/tools/geogrid/grid";
import { DEFAULT_ZOOM, DEPTHS } from "@/tools/geogrid/providers/provider";
import { actionPlan, planText } from "@/tools/geogrid/priority";
import { fromSummary, parseSources, sourceOf, SOURCE_LABEL, variantLabel, type ScanSummary } from "@/tools/geogrid/scan";
import { isTimeZone, repeatLabel, runsPerMonth } from "@/tools/geogrid/schedule";
import type { Business, Device, GridSpec, RepeatRule, Scan, ScanSource } from "@/tools/geogrid/types";
import { heatmapseoSecret, workerEnv } from "../app-settings";
import { SCAN_ID } from "../db";
import { queuedScan, runScheduler } from "../scheduler";
import { scanUnits, scheduleRefusal } from "../entitlements";
import { heatmapPng, imageBrand, toBase64 } from "../heatmap-png";
import { deleteSchedule, saveSchedule, setScheduleActive } from "../schedules";
import { activeSchedules, claimScan, returnAllowance, type ScanClaim } from "../tenant";
import { businessShape, DEMO_NOTE, line, money, paidTools, toBusiness, tool, ToolError, type AgentCtx, type McpTool, type ToolOutput } from "./tool";

const shortId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 10);
const pct = (v: number) => `${Math.round(v * 100)}%`;
const day = (iso: string) => new Date(iso).toISOString().slice(0, 16).replace("T", " ") + " UTC";
const scanUrl = (ctx: AgentCtx, id: string) => `${ctx.origin}/tools/geogrid/${id}`;

const gridShape = {
  gridSize: z.number().int().min(3).max(21).default(7).describe(`Points across: an odd number, one of ${GRID_SIZES.join(", ")}. 7 is a good first scan (49 points). Cost grows with the square of this.`),
  spacing: z.number().positive().max(50).default(1).describe("Distance between neighbouring points, in `unit`. The grid reaches (gridSize - 1) / 2 × spacing from the centre: size it to the business's real service area."),
  unit: z.enum(["mi", "km"]).default("mi"),
  shape: z.enum(["square", "circle"]).default("square").describe("A circle uses the same lattice clipped to a disc, about 20% fewer points."),
  depth: z.number().int().default(20).describe(`Results read per point: ${DEPTHS.join(", ")}. A business ranked below this counts as not found. 20 is the usual choice.`),
  center: z
    .object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) })
    .optional()
    .describe("Where to put the middle of the grid. Leave it out to centre on the business. Set it to centre on a town or area the business wants customers from."),
};

/** Google Maps, plus the 3-pack on Google Search when asked. */
const sourcesOf = (args: { localPack?: boolean }): ScanSource[] => (args.localPack ? ["maps", "pack"] : ["maps"]);

const scanShape = {
  business: businessShape,
  keywords: z.array(z.string().min(1).max(200)).min(1).max(10).describe('What customers search, e.g. ["plumber", "emergency plumber"]. Not the business name. One scan per keyword.'),
  ...gridShape,
  localPack: z.boolean().default(false).describe("Also scan the 3-pack on Google Search (the map box above the web results and its \"More places\" list) for each keyword. It reads the top 10 there, costs the same as the Maps scan and counts as one more scan."),
};

function gridOf(args: { business: { lat: number; lng: number }; center?: { lat: number; lng: number }; gridSize: number; spacing: number; unit: "mi" | "km"; shape: "square" | "circle" }): GridSpec {
  if (!GRID_SIZES.includes(args.gridSize)) throw new ToolError(`gridSize must be one of ${GRID_SIZES.join(", ")}.`);
  const center = args.center ?? args.business;
  return { shape: args.shape, size: args.gridSize, spacing: args.spacing, unit: args.unit, center: { lat: +center.lat.toFixed(6), lng: +center.lng.toFixed(6) }, disabled: [] };
}

function depthOf(depth: number) {
  if (!DEPTHS.includes(depth)) throw new ToolError(`depth must be one of ${DEPTHS.join(", ")}.`);
  return depth;
}

/** One scheduler tick, now: posts points that are waiting and collects answers that are ready. */
async function nudge(ctx: AgentCtx) {
  if (ctx.demo) return null;
  try {
    // The tick reads each workspace's own keys, so the environment's provider settings are passed through as they are.
    return await runScheduler({ ...workerEnv(), DB: ctx.db, HEATMAPSEO_SECRET: heatmapseoSecret(), SCHEDULER_SUBREQUESTS: "30" });
  } catch {
    return null; // the cron tick will do it
  }
}

/* ───────────── Reading a scan for an agent ───────────── */

const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

/** Average rank by direction from the centre, worst first. Not found counts as depth + 1, as in the app. */
function byDirection(scan: Scan) {
  const half = (scan.grid.size - 1) / 2;
  const ranks = ranksOf(scan, scan.targetIdx);
  const groups = new Map<string, { sum: number; n: number; top3: number }>();
  for (const [i, rank] of ranks) {
    const row = Math.floor(i / scan.grid.size);
    const col = i % scan.grid.size;
    const dx = col - half;
    const dy = half - row;
    const where = dx === 0 && dy === 0 ? "centre" : COMPASS[((Math.round((Math.atan2(dx, dy) * 180) / Math.PI / 45) % 8) + 8) % 8];
    const g = groups.get(where) ?? { sum: 0, n: 0, top3: 0 };
    g.sum += rank ?? scan.depth + 1;
    g.n++;
    if (rank !== null && rank <= 3) g.top3++;
    groups.set(where, g);
  }
  return [...groups].map(([where, g]) => ({ where, avg: g.sum / g.n, n: g.n, top3: g.top3 })).sort((a, b) => b.avg - a.avg);
}

/** The grid as text, north up: the business's rank at each point. */
function rankMap(scan: Scan) {
  const { size } = scan.grid;
  const inShape = new Set(latticePoints(scan.grid).map((p) => p.i));
  const ranks = ranksOf(scan, scan.targetIdx);
  const failed = new Set(scan.points.filter((p) => p.error).map((p) => p.i));
  const rows: string[] = [];
  for (let row = 0; row < size; row++) {
    let text = "";
    for (let col = 0; col < size; col++) {
      const i = row * size + col;
      const cell = !inShape.has(i) ? "" : failed.has(i) ? "x" : ranks.has(i) ? (ranks.get(i) ?? "–") : "·";
      text += String(cell).padStart(4);
    }
    rows.push(text);
  }
  return rows.join("\n");
}

/** The scan before this one of the same business, keyword and source. */
async function previousScan(ctx: AgentCtx, scan: Scan): Promise<Scan | null> {
  const row = await ctx.db
    .prepare(
      `SELECT summary FROM scans WHERE org_id = ?5 AND business_key = ?1 AND keyword = ?2 AND created_at < ?3 AND status != 'running'
         AND COALESCE(json_extract(summary, '$.source'), 'maps') = ?4
       ORDER BY created_at DESC LIMIT 1`,
    )
    .bind(scan.business.id, scan.keyword, scan.createdAt, sourceOf(scan), ctx.org)
    .first<{ summary: string }>();
  return row ? fromSummary(JSON.parse(row.summary) as ScanSummary) : null;
}

/**
 * `image`: the heatmap PNG goes with this answer, so the text gives its links instead of the grid in
 * digits. Without one (it couldn't be drawn) the grid is written out, north up.
 */
async function describeScan(ctx: AgentCtx, scan: Scan, image: { shareToken: string | null } | null = null): Promise<string> {
  const m = scanMetrics(scan);
  const failed = scan.points.filter((p) => p.error);
  const out: string[] = [
    `${scan.business.name}: "${scan.keyword}"`,
    line(`scan ${scan.id}`, day(scan.createdAt), variantLabel(scan), `${describeGrid(scan.grid)} (${scan.total} points)`, `depth ${scan.depth}`, scan.status, scan.provider === "mock" ? "DEMO DATA, not real rankings" : scan.status === "running" ? null : `cost ${money(scan.cost)}${scan.costSource === "estimate" ? " (estimated)" : ""}`),
    scanUrl(ctx, scan.id),
  ];
  if (image) {
    out.push(`Heatmap image (attached): ${ctx.origin}/api/geogrid/scans/${scan.id}/heatmap.png (opens when signed in, or with the API key as a Bearer header)`);
    if (image.shareToken) out.push(`Public image (the scan's share link is on): ${ctx.origin}/share/${image.shareToken}/heatmap.png`);
  }

  if (scan.status === "running") {
    out.push("", `Still collecting: ${scan.points.length} of ${scan.total} points are in. Queued results usually arrive within 3 to 8 minutes of the run. Call get_scan again in a minute or two; the numbers below cover only the points that are in.`);
  }
  if (failed.length) out.push("", `${failed.length} point${failed.length === 1 ? "" : "s"} failed: ${failed[0].error}`);
  if (!m.n) return out.join("\n");

  out.push(
    "",
    `Average rank: ${m.avgRank!.toFixed(1)} (a point where the business isn't in the top ${scan.depth} counts as ${m.notFoundAs})`,
    `Top 3: ${m.top3} of ${m.n} points (${pct(m.solv)})`,
    `Found: ${m.found} of ${m.n} points (${pct(m.foundPct)})${m.avgFound !== null ? `, average rank where found ${m.avgFound.toFixed(1)}` : ""}`,
    `Visibility: ${pct(m.visibility)} (weighted: #1 = 20, #2 = 18, #3 = 15, #4–6 = 5, #7–10 = 3, #11–20 = 1)`,
  );

  const before = await previousScan(ctx, scan);
  if (before) {
    const b = scanMetrics(before);
    if (b.n) out.push(`Previous scan (${before.id}, ${day(before.createdAt)}): average rank ${b.avgRank!.toFixed(1)} → ${m.avgRank!.toFixed(1)}, top 3 ${pct(b.solv)} → ${pct(m.solv)}`);
  }

  if (!image) out.push("", "Rank at each point, north up (– not in the results, x failed, · not in yet):", rankMap(scan));

  const dirs = byDirection(scan).filter((d) => d.where !== "centre");
  if (dirs.length > 1) {
    const fmt = (d: (typeof dirs)[number]) => `${d.where} ${d.avg.toFixed(1)} (top 3 at ${d.top3} of ${d.n})`;
    out.push("", `Weakest directions from the centre, by average rank: ${dirs.slice(0, 3).map(fmt).join("; ")}`, `Strongest: ${dirs.slice(-2).reverse().map(fmt).join("; ")}`);
  }

  const rivals = competitorStats(scan).filter((c) => c.idx !== scan.targetIdx).slice(0, 5);
  if (rivals.length) {
    out.push("", "Top competitors on this grid (average rank · top-3 share · rating):");
    rivals.forEach((c, n) => {
      const p = scan.places[c.idx];
      out.push(`${n + 1}. ${line(p.name, c.avgRank.toFixed(1), pct(c.solv), p.rating != null ? `${p.rating.toFixed(1)}★${p.reviews != null ? ` (${p.reviews.toLocaleString("en-US")})` : ""}` : null, p.placeId ? `placeId ${p.placeId}` : null)}`);
    });
    const firsts = new Map<number, number>();
    for (const p of scan.points) if (!p.error && p.ranked.length) firsts.set(p.ranked[0], (firsts.get(p.ranked[0]) ?? 0) + 1);
    const top = [...firsts].sort((a, b) => b[1] - a[1]).slice(0, 3);
    if (top.length) out.push(`Ranks #1 most often: ${top.map(([idx, n]) => `${scan.places[idx].name} (${n} of ${m.n} points)`).join("; ")}`);
  }

  // Worked out from the numbers above (no model): the same scan always gives the same plan.
  const plan = scan.status === "running" ? null : actionPlan(scan, before);
  if (plan) out.push("", planText(plan));
  return out.join("\n");
}

/* ───────────── Tools ───────────── */

const paid = paidTools({
  id: "geogrid",
  title: "Run a geo-grid scan",
  what: "a Google Maps rank scan across a grid of points around a business, one scan per keyword (two with localPack: Maps and the Google Search 3-pack), in queued mode ($0.0006 per point per keyword for each)",
  returns: "Returns scan ids at once; results arrive a few minutes later, so read them with get_scan.",
  shape: scanShape,
  estimate: (args) => {
    const points = activePoints(gridOf(args)).length;
    const depth = depthOf(args.depth);
    const sources = sourcesOf(args);
    const cost = estimateRun(points, args.keywords.length, depth, "queued", sources);
    const each = sources.map((s) => `${SOURCE_LABEL[s]} $${+(USD_PER_SERP_QUEUED * serpsPerPoint(depthFor(s, depth), s)).toFixed(4)} at depth ${depthFor(s, depth)}`).join(", ");
    return {
      usd: cost.usd,
      detail: `${points} points × ${args.keywords.length} keyword${args.keywords.length === 1 ? "" : "s"}${sources.length > 1 ? " × 2 (Google Maps and the 3-pack)" : ""} = ${cost.requests} queued searches (${each}). A point DataForSEO fails is sent once more, so the bill can come in slightly above this.`,
    };
  },
  run: async (args, ctx, estimate) => {
    const business = toBusiness(args.business);
    const grid = gridOf(args);
    const depth = depthOf(args.depth);
    const now = Date.now();
    const runId = shortId();
    const keywords = [...new Set(args.keywords.map((k) => k.trim().toLowerCase()).filter(Boolean))];
    const device: Device = "mobile"; // every scan reads mobile results
    // Included scans on our key while they last, then the workspace's own key (the same rule as the scan page).
    const sources = sourcesOf(args);
    const units = scanUnits(activePoints(grid).length) * keywords.length * sources.length;
    let claim: ScanClaim | null = null;
    if (!ctx.demo && ctx.keys) {
      claim = await claimScan(ctx.db, ctx.org, ctx.payer.plan, ctx.keys, units, grid.size, now);
      if ("refusal" in claim) throw new ToolError(`Refused: ${claim.refusal} Nothing was run or billed.`);
    }
    const key = claim && "key" in claim ? claim : null;
    const made = keywords.flatMap((keyword) => sources.map((source) => queuedScan(ctx.db, ctx.org, { id: shortId(), runId, business, keyword, grid, depth: depthFor(source, depth), zoom: DEFAULT_ZOOM, source, device, mock: ctx.demo, now, key: key?.key })));
    try {
      await ctx.db.batch(made.flatMap((s) => s.statements));
    } catch (e) {
      if (key) await returnAllowance(ctx.db, ctx.org, key.allowance, units, now);
      throw e;
    }
    const tick = await nudge(ctx);

    const rows = made.map(({ scan }) => `- "${scan.keyword}" (${variantLabel(scan)}): scan ${scan.id} · ${scanUrl(ctx, scan.id)}`);
    if (ctx.demo) return [`Made ${made.length} demo scan${made.length === 1 ? "" : "s"} (${gridLabel(grid)}, ${made[0].scan.total} points). ${DEMO_NOTE}`, ...rows, "They are complete: read them with get_scan."].join("\n");
    return [
      `Queued ${made.length} scan${made.length === 1 ? "" : "s"} of ${business.name} (${gridLabel(grid)}, ${made[0].scan.total} points each). Estimated cost ${money(estimate.usd)}; the real charge is recorded on each scan.`,
      ...rows,
      tick?.posted ? `${tick.posted} points were sent to DataForSEO just now.` : "The points are sent on the next scheduler tick, within 2 minutes.",
      "Results usually arrive 3 to 8 minutes after sending. Call get_scan with a scan id to read progress and results; wait a couple of minutes before the first call.",
    ].join("\n");
  },
});

const listScans = tool({
  name: "list_scans",
  title: "List geo-grid scans",
  description: "Free. Geo-grid scans already made, newest first, with their headline numbers. Check this before running a new scan: a recent one may already answer the question.",
  shape: {
    business: z.string().max(200).optional().describe("Only scans whose business name contains this."),
    keyword: z.string().max(200).optional().describe("Only scans of exactly this keyword."),
    limit: z.number().int().min(1).max(100).default(20),
  },
  handler: async (args, ctx) => {
    const { results } = await ctx.db.prepare("SELECT summary FROM scans WHERE org_id = ?1 ORDER BY created_at DESC LIMIT 500").bind(ctx.org).all<{ summary: string }>();
    const name = args.business?.trim().toLowerCase();
    const keyword = args.keyword?.trim().toLowerCase();
    const scans = results
      .map((r) => fromSummary(JSON.parse(r.summary) as ScanSummary))
      .filter((s) => (!name || s.business.name.toLowerCase().includes(name)) && (!keyword || s.keyword.toLowerCase() === keyword))
      .slice(0, args.limit);
    if (!scans.length) return "No scans match.";
    return [
      "id · when · business · keyword · source · grid · status · average rank · top-3 share · found · cost",
      ...scans.map((s) => {
        const m = scanMetrics(s);
        return line(s.id, day(s.createdAt), s.business.name, `"${s.keyword}"`, variantLabel(s), `${gridLabel(s.grid)} ${s.grid.spacing} ${s.grid.unit}`, s.status === "running" ? `running ${s.points.length}/${s.total}` : s.status, m.n ? m.avgRank!.toFixed(1) : "–", m.n ? pct(m.solv) : "–", m.n ? pct(m.foundPct) : "–", s.provider === "mock" ? "demo" : fmtUsd(s.cost));
      }),
    ].join("\n");
  },
});

const getScan = tool({
  name: "get_scan",
  title: "Read a geo-grid scan",
  description:
    "Free. One scan: the heatmap as an image (PNG: the business's rank at every grid point, coloured like the app, north up) and a compact summary: average rank, top-3 share, the weakest directions, the top competitors, the change since the previous scan, and a Top Priority action plan (one top action with impact and effort, why, expected outcome and where to start, plus 2-3 more) worked out from those numbers. While a scan is still collecting it reports progress and the image shows the points that are in; call again a minute or two later.",
  shape: { id: z.string().regex(SCAN_ID).describe("The scan id from run_geogrid or list_scans.") },
  openWorld: true, // a scan still collecting is fetched from the provider
  handler: async (args, ctx): Promise<string | ToolOutput> => {
    const load = async () => {
      const row = await ctx.db.prepare("SELECT data, share_token FROM scans WHERE id = ?1 AND org_id = ?2").bind(args.id, ctx.org).first<{ data: string; share_token: string | null }>();
      return row ? { scan: JSON.parse(row.data) as Scan, shareToken: row.share_token ?? null } : null;
    };
    let found = await load();
    if (!found) throw new ToolError(`There is no scan ${args.id}. list_scans shows the ones that exist.`);
    // Still being collected by the server: take a turn at it now rather than waiting for the cron.
    if (found.scan.status === "running" && found.scan.queued && (await nudge(ctx))) found = (await load()) ?? found;
    const { scan, shareToken } = found;
    let png: Uint8Array | null = null;
    try {
      png = (await heatmapPng(scan, ctx.org, await imageBrand(ctx.db, ctx.org, ctx.payer.plan), ctx.origin)).png;
    } catch (e) {
      console.error("[mcp] heatmap image", e);
    }
    const text = await describeScan(ctx, scan, png ? { shareToken } : null);
    return png ? { text, images: [{ data: toBase64(png), mimeType: "image/png" }] } : text;
  },
});

interface ScheduleListRow {
  id: string;
  keyword: string;
  business: string;
  grid: string;
  depth: number;
  rule: string;
  tz: string;
  next_run_at: number;
  active: number;
  last_scan_id: string | null;
  sources: string;
  device: string;
}

const perRun = (grid: GridSpec, depth: number, sources: ScanSource[] = ["maps"]) => sources.reduce((sum, s) => sum + estimateCost(activePoints(grid).length, 1, depthFor(s, depth), "queued", s).usd, 0);

function describeSchedule(r: ScheduleListRow) {
  const rule = JSON.parse(r.rule) as RepeatRule;
  const grid = JSON.parse(r.grid) as GridSpec;
  const sources = parseSources(r.sources ? JSON.parse(r.sources) : "maps");
  const usd = perRun(grid, r.depth, sources);
  return line(`schedule ${r.id}`, (JSON.parse(r.business) as Business).name, `"${r.keyword}"`, sources.map((s) => SOURCE_LABEL[s]).join(" + "), `${repeatLabel(rule).toLowerCase()} at ${rule.time} ${r.tz}`, r.active ? `next ${day(new Date(r.next_run_at * 1000).toISOString())}` : "paused", gridLabel(grid), `${fmtUsd(usd)} a run, about ${fmtUsd(usd * runsPerMonth(rule))} a month`, r.last_scan_id ? `last scan ${r.last_scan_id}` : null);
}

const LIST_COLUMNS = "id, keyword, business, grid, depth, rule, tz, next_run_at, active, last_scan_id, sources, device";

const listSchedules = tool({
  name: "list_scan_schedules",
  title: "List repeating scans",
  description: "Free. Every repeating scan: which business and keyword, how often, when it runs next, and what it costs per run and per month.",
  shape: {},
  handler: async (_args, ctx) => {
    const { results } = await ctx.db.prepare(`SELECT ${LIST_COLUMNS} FROM schedules WHERE org_id = ?1 ORDER BY created_at DESC LIMIT 200`).bind(ctx.org).all<ScheduleListRow>();
    return results.length ? results.map(describeSchedule).join("\n") : "No scans repeat yet.";
  },
});

const scheduleScan = tool({
  name: "schedule_scan",
  title: "Make a scan repeat",
  description: "Commits to future spending. Makes an existing scan repeat on the server with the same business, keyword, grid and sources (Google Maps, plus the 3-pack when the scan's run had one), in queued mode ($0.0006 per point for each source). There is one repeat rule per business + keyword: scheduling it again replaces the rule. Tell the user the cost per run and per month first, and pass the per-run amount they agreed to as maxCostUsd.",
  // Replaces the business + keyword's rule, and commits to paid scans on Google Maps from then on.
  readOnly: false,
  destructive: true,
  idempotent: true,
  openWorld: true,
  shape: {
    scanId: z.string().regex(SCAN_ID).describe("The scan to repeat."),
    every: z.number().int().min(1).max(366).default(1),
    unit: z.enum(["day", "week", "month"]).default("week"),
    start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("Date of the first repeat, YYYY-MM-DD. Default: tomorrow."),
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).default("09:00").describe("Time of day, HH:MM, in `timezone`. Ranks shift through the day and with opening hours, so keep it the same as the first scan when comparing."),
    timezone: z.string().max(64).default("UTC").describe('IANA time zone of `start` and `time`, e.g. "America/Chicago".'),
    maxCostUsd: z.number().positive().max(1000).describe("The most one run may cost, in USD. Refused if a run is estimated above it."),
  },
  handler: async (args, ctx) => {
    if (!isTimeZone(args.timezone)) throw new ToolError(`"${args.timezone}" is not an IANA time zone. Use a name like America/Chicago.`);
    const row = await ctx.db.prepare("SELECT data FROM scans WHERE id = ?1 AND org_id = ?2").bind(args.scanId, ctx.org).first<{ data: string }>();
    if (!row) throw new ToolError(`There is no scan ${args.scanId}.`);
    const scan = JSON.parse(row.data) as Scan;
    // Repeat every source the scan's run read (Maps, and the 3-pack if it had one), at the run's Maps depth.
    const { results: run } = await ctx.db.prepare("SELECT json_extract(data, '$.source') AS source, json_extract(data, '$.depth') AS depth FROM scans WHERE org_id = ?1 AND run_id = ?2 AND keyword = ?3").bind(ctx.org, scan.runId, scan.keyword).all<{ source: string | null; depth: number | null }>();
    const sources = parseSources([sourceOf(scan), ...run.map((r) => r.source ?? "maps")]);
    const depth = Math.max(scan.depth, ...run.map((r) => Number(r.depth) || 0));
    const usd = ctx.demo ? 0 : perRun(scan.grid, depth, sources);
    if (usd > args.maxCostUsd + 1e-9) throw new ToolError(`Refused: each run is estimated at ${fmtUsd(usd)}, above maxCostUsd ${fmtUsd(args.maxCostUsd)}. Nothing was scheduled.`);
    const rule: RepeatRule = { every: args.every, unit: args.unit, start: args.start ?? new Date(Date.now() + 86_400_000).toISOString().slice(0, 10), time: args.time };
    const existing = await ctx.db.prepare("SELECT active FROM schedules WHERE org_id = ?1 AND business_key = ?2 AND keyword = ?3").bind(ctx.org, scan.business.id, scan.keyword).first<{ active: number }>();
    if (!existing?.active) {
      const refused = scheduleRefusal(ctx.payer.plan, await activeSchedules(ctx.db, ctx.org));
      if (refused) throw new ToolError(refused);
    }
    let saved;
    try {
      saved = await saveSchedule(ctx.db, ctx.org, { business: scan.business, keyword: scan.keyword, grid: scan.grid, depth, zoom: scan.zoom, rule, tz: args.timezone, scanId: scan.id, sources, device: "mobile" });
    } catch {
      throw new ToolError("Repeating scans need migration 0002 applied to the database.");
    }
    if (!saved) throw new ToolError("The schedule couldn't be saved.");
    return [
      `Scheduled: ${scan.business.name}, "${scan.keyword}" on ${sources.map((s) => SOURCE_LABEL[s]).join(" + ")}, ${repeatLabel(rule).toLowerCase()} at ${rule.time} ${args.timezone}. Schedule id ${saved.id}.`,
      `Next run ${day(saved.nextRunAt)}. ${ctx.demo ? DEMO_NOTE : `About ${fmtUsd(usd)} a run, ${fmtUsd(usd * runsPerMonth(rule))} a month.`}`,
      "Each run appears in list_scans. Pause or stop it with update_scan_schedule.",
    ].join("\n");
  },
});

const updateSchedule = tool({
  name: "update_scan_schedule",
  title: "Pause, resume or stop a repeating scan",
  description: "Free. pause: no more runs until resumed. resume: runs again from the next due time (runs missed while paused are not made up). stop: removes the repeat rule for good; scans already made are kept.",
  // stop deletes the rule.
  readOnly: false,
  destructive: true,
  idempotent: true,
  openWorld: false,
  shape: { id: z.string().regex(SCAN_ID).describe("The schedule id from list_scan_schedules."), action: z.enum(["pause", "resume", "stop"]) },
  handler: async (args, ctx) => {
    if (args.action === "stop") {
      if (!(await deleteSchedule(ctx.db, ctx.org, args.id))) throw new ToolError(`There is no schedule ${args.id}.`);
      return `Stopped: schedule ${args.id} is removed. Its past scans are kept.`;
    }
    const s = await setScheduleActive(ctx.db, ctx.org, args.id, args.action === "resume");
    if (!s) throw new ToolError(`There is no schedule ${args.id}.`);
    return s.active ? `Resumed: "${s.keyword}" runs next ${day(s.nextRunAt)}.` : `Paused: "${s.keyword}" will not run until it is resumed.`;
  },
});

export const geogridTools: McpTool[] = [...paid, listScans, getScan, listSchedules, scheduleScan, updateSchedule];
