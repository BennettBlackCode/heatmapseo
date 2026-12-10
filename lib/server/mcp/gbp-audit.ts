/**
 * GBP audits for agents. The run itself is `gbpAuditTool` from tools/gbp-audit,
 * the same code the app's audit route runs; this only describes it to the MCP
 * server, records what it cost and turns the result into text.
 */
import { z } from "zod";
import { gbpAuditTool } from "@/tools/gbp-audit";
import { estimateLines } from "@/tools/gbp-audit/cost";
import { buildReport } from "@/tools/gbp-audit/report";
import { ADDONS, DEFAULT_COMPETITORS, MAX_COMPETITORS, type Audit, type AuditSummary, type GbpAuditInput } from "@/tools/gbp-audit/types";
import { fmtUsd } from "@/tools/geogrid/grid";
import { SCAN_ID } from "../db";
import { saveAudit } from "../gbp-db";
import { charge } from "../spend";
import { businessShape, DEMO_NOTE, line, paidTools, toBusiness, tool, ToolError, type AgentCtx, type McpTool } from "./tool";

const day = (iso: string) => new Date(iso).toISOString().slice(0, 10);
const auditUrl = (ctx: AgentCtx, id: string) => `${ctx.origin}/tools/gbp-audit/${id}`;
const MISSING_TABLE = "GBP audits need migration 0003 applied to the database.";

const competitorShape = z.object({
  name: z.string().min(1).max(300),
  placeId: z.string().max(200).optional(),
  cid: z.string().max(40).optional(),
  lat: z.number().optional(),
  lng: z.number().optional(),
  address: z.string().max(300).optional(),
});

const auditShape = {
  business: businessShape,
  competitors: z.array(competitorShape).max(MAX_COMPETITORS).optional().describe("Who to compare against, e.g. the top competitors get_scan listed (name and placeId). Leave out to find the most-reviewed listings in the same category nearby, which costs one extra search."),
  competitorCount: z.number().int().min(1).max(MAX_COMPETITORS).default(DEFAULT_COMPETITORS).describe("How many competitors to find when `competitors` is left out."),
  include: z.array(z.enum(["reviews", "posts", "qa"])).optional().describe("Extra lookups, each billed per business: reviews (new reviews per month, owner replies), posts (last post), qa (questions answered). Default: all three."),
};

function inputOf(args: { business: z.infer<typeof businessShape>; competitors?: z.infer<typeof competitorShape>[]; competitorCount: number; include?: ("reviews" | "posts" | "qa")[] }): GbpAuditInput {
  return {
    business: toBusiness(args.business),
    competitors: args.competitors?.length ? args.competitors : undefined,
    competitorSource: args.competitors?.length ? "given" : undefined,
    competitorCount: args.competitorCount,
    addons: args.include ? ADDONS.filter((a) => args.include!.includes(a)) : ADDONS,
  };
}

function describeAudit(ctx: AgentCtx, audit: Audit): string {
  const report = buildReport(audit);
  const names = [audit.subject.name, ...audit.competitors.map((c) => c.name)];
  const out = [
    `GBP audit: ${audit.subject.name}`,
    line(`audit ${audit.id}`, day(audit.createdAt), audit.provider === "mock" ? "DEMO DATA, not a real profile" : `cost ${fmtUsd(audit.cost)}`),
    auditUrl(ctx, audit.id),
    "",
    `Score: ${report.score} of 100${report.rivalScore !== null ? ` (competitors average ${report.rivalScore})` : ""}`,
    `Scores: ${names.map((n, i) => `${n} ${report.scores[i]}`).join("; ")}`,
  ];
  if (report.fixes.length) {
    out.push("", "Fixes, biggest gain first (score points):");
    report.fixes.forEach((f, n) => out.push(`${n + 1}. ${f.title} (+${f.points}). ${f.them ? "" : `Now: ${f.you}. `}${f.tip}`));
  } else out.push("", "No gaps against these competitors.");
  out.push("", `Head to head (${names.join(" | ")} | competitor average):`);
  for (const row of report.rows) out.push(`${row.label}: ${[...row.cells.map((c) => c.text), row.avg || "–"].join(" | ")}`);
  if (audit.notes.length) out.push("", `Notes: ${audit.notes.join(" ")}`);
  return out.join("\n");
}

const paid = paidTools({
  id: "gbp-audit",
  title: "Run a GBP audit",
  what: "a Google Business Profile audit: the profile scored 0 to 100 against its competitors, takes 20 to 60 seconds",
  returns: "Returns the score, the fixes ordered by how many score points each is worth, and a head-to-head table.",
  shape: auditShape,
  estimate: (args) => {
    const input = inputOf(args);
    const lines = estimateLines(input);
    return { usd: gbpAuditTool.estimateCost(input), detail: `Up to: ${lines.map((l) => `${l.label} ${l.calls} × = ${fmtUsd(l.usd)}`).join(", ")}. The real charge is recorded after the run and is usually lower.` };
  },
  run: async (args, ctx) => {
    const audit = await gbpAuditTool.run(inputOf(args), { keys: ctx.demo || !ctx.dataforseo ? {} : { dataforseo: `${ctx.dataforseo.login}:${ctx.dataforseo.password}` } });
    // Paid for: record the charge and keep the result even if something below fails.
    await charge(ctx.db, ctx.org, "gbp-audit", audit.id, audit.cost);
    let saved = true;
    try {
      await saveAudit(ctx.db, ctx.org, audit);
    } catch {
      saved = false;
    }
    return [describeAudit(ctx, audit), ctx.demo ? `\n${DEMO_NOTE}` : "", saved ? "" : `\nThis audit could not be stored (${MISSING_TABLE}), so the link above won't open.`].join("");
  },
});

const listAudits = tool({
  name: "list_gbp_audits",
  title: "List GBP audits",
  description: "Free. GBP audits already made, newest first: score, competitor average and number of gaps. Check this before running a new audit.",
  shape: { business: z.string().max(200).optional().describe("Only audits whose business name contains this."), limit: z.number().int().min(1).max(100).default(20) },
  handler: async (args, ctx) => {
    let results: { summary: string }[];
    try {
      results = (await ctx.db.prepare("SELECT summary FROM gbp_audits WHERE org_id = ?1 ORDER BY created_at DESC LIMIT 500").bind(ctx.org).all<{ summary: string }>()).results;
    } catch {
      throw new ToolError(MISSING_TABLE);
    }
    const name = args.business?.trim().toLowerCase();
    const audits = results
      .map((r) => JSON.parse(r.summary) as AuditSummary)
      .filter((a) => !name || a.business.name.toLowerCase().includes(name))
      .slice(0, args.limit);
    if (!audits.length) return "No audits match.";
    return ["id · when · business · score · competitor average · gaps · cost", ...audits.map((a) => line(a.id, day(a.createdAt), a.business.name, a.score, a.rivalScore ?? "–", a.fixes, a.provider === "mock" ? "demo" : fmtUsd(a.cost)))].join("\n");
  },
});

const getAudit = tool({
  name: "get_gbp_audit",
  title: "Read a GBP audit",
  description: "Free. One stored audit: the score, the fixes in order of score points, and the head-to-head table against each competitor.",
  shape: { id: z.string().regex(SCAN_ID).describe("The audit id from run_gbp_audit or list_gbp_audits.") },
  handler: async (args, ctx) => {
    let row: { data: string } | null;
    try {
      row = await ctx.db.prepare("SELECT data FROM gbp_audits WHERE id = ?1 AND org_id = ?2").bind(args.id, ctx.org).first<{ data: string }>();
    } catch {
      throw new ToolError(MISSING_TABLE);
    }
    if (!row) throw new ToolError(`There is no audit ${args.id}. list_gbp_audits shows the ones that exist.`);
    return describeAudit(ctx, JSON.parse(row.data) as Audit);
  },
});

export const gbpAuditTools: McpTool[] = [...paid, listAudits, getAudit];
