import { scanUpsert } from "@/lib/server/d1";
import { getDb, noStore } from "@/lib/server/db";
import { queuedScan } from "@/lib/server/scheduler";
import { nudgeScheduler } from "@/lib/server/scheduler-nudge";
import { scanBudgetRefusal } from "@/lib/server/spend";
import { activePoints, depthFor, estimateRun, GRID_SIZES } from "@/tools/geogrid/grid";
import { getProvider } from "@/tools/geogrid/providers";
import { DEFAULT_ZOOM, DEPTHS } from "@/tools/geogrid/providers/provider";
import { newScan, parseSources } from "@/tools/geogrid/scan";
import { isRepeatRule } from "@/tools/geogrid/schedule";
import type { Business, Device, GridSpec, Schedule } from "@/tools/geogrid/types";
import { scanRefusal, scanUnits } from "@/lib/server/entitlements";
import { claimScan, returnAllowance, type ScanClaim } from "@/lib/server/tenant";
import { apiWorkspace } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

/**
 * Every scan, newest first, in the compact "summary" form (the business's own
 * rank per point, no competitors). A full scan is ~100 KB; a summary is ~2 KB,
 * so the list stays fast with hundreds of scans. Summaries are stored ready-made,
 * so this never parses scan JSON.
 */
export async function GET() {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const db = await getDb();
  if (!db) return Response.json({ error: "No database is configured" }, { status: 501, headers: noStore });
  const { results } = await db.prepare("SELECT summary FROM scans WHERE org_id = ?1 ORDER BY created_at DESC LIMIT 1000").bind(ws.id).all<{ summary: string }>();
  return new Response(`{"scans":[${results.map((r) => r.summary).join(",")}]}`, { headers: { "Content-Type": "application/json", ...noStore } });
}

const shortId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 10);
const num = (v: unknown) => typeof v === "number" && Number.isFinite(v);

/**
 * Reserve a whole run, including all keywords and sources. Standard (the
 * default for server callers) creates queued tasks. Instant stores the same
 * plan and key decision before the browser starts asking for live points.
 *
 * `sources` ("maps", "pack" or both) pick which Google results are read: the Google
 * Maps list, the 3-pack on Google Search, or both. Two sources make two scans per
 * keyword, in one run. A 3-pack scan reads the top 10 (`depthFor`), so it costs the
 * same as a Maps point. Every scan reads mobile results.
 */
export async function POST(request: Request) {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const db = await getDb();
  if (!db) return Response.json({ error: "No database is configured" }, { status: 501, headers: noStore });
  let body: { business?: Business; keywords?: unknown; grid?: GridSpec; depth?: unknown; schedule?: Schedule; sources?: unknown; device?: unknown; mode?: unknown; included?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Body must be JSON" }, { status: 400, headers: noStore });
  }
  const { business: b, grid: g } = body;
  const keywords = Array.isArray(body.keywords) ? [...new Set(body.keywords.filter((k): k is string => typeof k === "string").map((k) => k.trim().toLowerCase().slice(0, 700)).filter(Boolean))] : [];
  const depth = Number(body.depth);
  if (!b || typeof b.id !== "string" || typeof b.name !== "string" || !num(b.lat) || !num(b.lng)) return Response.json({ error: "A business with id, name, lat and lng is required" }, { status: 400, headers: noStore });
  if (!keywords.length || keywords.length > 10) return Response.json({ error: "Send 1 to 10 keywords" }, { status: 400, headers: noStore });
  if (!DEPTHS.includes(depth)) return Response.json({ error: `depth must be one of ${DEPTHS.join(", ")}` }, { status: 400, headers: noStore });
  if (!g || !GRID_SIZES.includes(g.size) || !num(g.spacing) || g.spacing <= 0 || g.spacing > 50 || (g.unit !== "mi" && g.unit !== "km") || (g.shape !== "square" && g.shape !== "circle") || !g.center || !num(g.center.lat) || !num(g.center.lng)) {
    return Response.json({ error: "Invalid grid" }, { status: 400, headers: noStore });
  }
  const grid: GridSpec = { shape: g.shape, size: g.size, spacing: g.spacing, unit: g.unit, center: { lat: +g.center.lat.toFixed(6), lng: +g.center.lng.toFixed(6) }, disabled: Array.isArray(g.disabled) ? g.disabled.filter((i) => Number.isInteger(i)) : [] };
  const active = activePoints(grid);
  const points = active.length;
  if (active.some((p) => !Number.isFinite(p.lat) || !Number.isFinite(p.lng) || Math.abs(p.lat) > 90 || Math.abs(p.lng) > 180)) {
    return Response.json({ error: "The grid extends beyond valid map coordinates." }, { status: 400, headers: noStore });
  }
  if (!points) return Response.json({ error: "Every point is switched off" }, { status: 400, headers: noStore });
  const sources = parseSources(body.sources);
  // Every new scan reads mobile results: one kind of result, nothing to choose.
  const device: Device = "mobile";
  const schedule: Schedule = body.schedule === "weekly" || body.schedule === "monthly" || isRepeatRule(body.schedule) ? body.schedule : "once";

  const mock = getProvider(ws.creds).id === "mock";
  const mode = body.mode === "live" ? "live" : "queued";
  const now = Date.now();
  // The plan's limits: grid size and repeats here; the scans themselves, counted in 9×9 scans, by claimScan.
  // The run goes on the plan's included scans (our key) while they last, then the workspace's own key. Demo data is free.
  const refused = scanRefusal(ws.plan, { gridSize: grid.size, units: 0, repeats: schedule !== "once", used: 0, ownKey: !!ws.keys.own || ws.keys.demo });
  if (refused) return Response.json({ error: refused, upgrade: true }, { status: 403, headers: noStore });
  const units = scanUnits(points) * keywords.length * sources.length;
  let claim: ScanClaim | null = null;
  if (!mock) {
    claim = await claimScan(db, ws.id, ws.plan, ws.keys, units, grid.size, now);
    if ("refusal" in claim) return Response.json({ error: claim.refusal, upgrade: true }, { status: 403, headers: noStore });
    if (body.included === true && claim.key === "own") {
      return Response.json({ error: "Your included scans changed. Refresh to check the cost on your own key." }, { status: 409, headers: noStore });
    }
    const over = await scanBudgetRefusal(db, ws, claim.key, !!ws.keys.own, estimateRun(points, keywords.length, depth, mode, sources).usd, now);
    if (over) {
      await returnAllowance(db, ws.id, claim.allowance, units, now);
      return Response.json({ error: over }, { status: 402, headers: noStore });
    }
  }
  const claimed = claim && "key" in claim ? claim : null;
  const business: Business = { id: b.id, name: b.name, address: b.address ?? "", lat: b.lat, lng: b.lng, placeId: b.placeId, cid: b.cid, rating: b.rating, reviews: b.reviews, category: b.category, openNow: b.openNow };
  const runId = shortId();
  const made = keywords.flatMap((keyword) => sources.map((source) => {
    const args = { id: shortId(), runId, business, keyword, grid, depth: depthFor(source, depth), zoom: DEFAULT_ZOOM, source, device, schedule };
    if (mode === "queued") return queuedScan(db, ws.id, { ...args, mock, now, key: claimed?.key });
    const scan = { ...newScan({ ...args, provider: mock ? "mock" : "dataforseo", createdAt: new Date(now).toISOString() }), key: claimed?.key };
    const statements = [scanUpsert(db, ws.id, scan)];
    if (claimed && claimed.allowance.kind !== "none") {
      const available = Object.fromEntries(active.map(({ i }) => [i, 0]));
      statements.push(db.prepare("UPDATE scans SET instant_points = ?3 WHERE id = ?1 AND org_id = ?2").bind(scan.id, ws.id, JSON.stringify(available)));
    }
    return { scan, statements };
  }));
  try {
    await db.batch(made.flatMap((m) => m.statements));
  } catch (e) {
    if (claimed) await returnAllowance(db, ws.id, claimed.allowance, units, now);
    throw e;
  }
  if (!mock && mode === "queued") await nudgeScheduler();
  return Response.json({ scans: made.map((m) => m.scan) }, { headers: noStore });
}
