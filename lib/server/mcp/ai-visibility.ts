/**
 * AI visibility for agents. A check runs in slices (lib/server/ai-visibility.ts):
 * run_ai_visibility creates it and works on it for up to ~25 seconds, and
 * get_ai_visibility moves an unfinished check forward again before reporting,
 * the way get_scan collects a queued scan.
 */
import { z } from "zod";
import { advanceRun, createRun, getAiDb, listRuns, loadRun, NO_DB, type RunDetail } from "@/lib/server/ai-visibility";
import { ENGINE_IDS, ENGINES, estimateCost, DEFAULT_ENGINES } from "@/tools/ai-visibility/engines";
import { getAiProvider } from "@/tools/ai-visibility/providers";
import { normalizeInput } from "@/tools/ai-visibility/run";
import { MAX_PROMPTS, type AiRun, type EngineId } from "@/tools/ai-visibility/types";
import { fmtUsd } from "@/tools/geogrid/grid";
import { SCAN_ID } from "../db";
import { businessShape, line, money, paidTools, toBusiness, tool, ToolError, type AgentCtx, type McpTool } from "./tool";

const RUN_BUDGET_MS = 25_000;
const day = (iso: string) => new Date(iso).toISOString().slice(0, 10);
const pct = (n: number | null) => (n === null ? "–" : `${Math.round(n * 100)}%`);
const runUrl = (ctx: AgentCtx, id: string) => `${ctx.origin}/tools/ai-visibility/${id}`;

const shape = {
  business: businessShape,
  prompts: z.array(z.string().min(3).max(300)).min(1).max(MAX_PROMPTS).describe("Questions a customer might ask an AI, e.g. \"best plumber in Austin\". Up to 10."),
  engines: z.array(z.enum(ENGINE_IDS as [EngineId, ...EngineId[]])).optional().describe(`Which AIs to ask. Default ${DEFAULT_ENGINES.join(" + ")} (about $${ENGINES.chatgpt.live} an answer). perplexity (~$${ENGINES.perplexity.live}) and claude (~$${ENGINES.claude.live} an answer) cost more: add them only when the user wants them.`),
  domain: z.string().max(200).optional().describe("The business's website, e.g. radiantplumbing.com. Helps spot it in answers and cited sources."),
  queued: z.boolean().default(false).describe("ChatGPT and Gemini through DataForSEO's queue: about a third of the price, answers in minutes instead of seconds."),
};

type Args = { business: z.infer<typeof businessShape>; prompts: string[]; engines?: EngineId[]; domain?: string; queued: boolean };

const inputOf = (a: Args) => normalizeInput({ business: toBusiness(a.business), prompts: a.prompts, engines: a.engines?.length ? a.engines : DEFAULT_ENGINES, domain: a.domain ?? null, mode: a.queued ? "queued" : "live" });

async function db() {
  const d = await getAiDb();
  if (!d) throw new ToolError(NO_DB);
  return d;
}

function describe(ctx: AgentCtx, { run, report }: RunDetail): string {
  const m = report.metrics;
  const out = [
    `AI visibility: ${run.business.name}`,
    line(`check ${run.id}`, day(run.createdAt), run.status === "running" ? `running, ${run.done} of ${run.total} answers in` : run.status, run.provider === "mock" ? "DEMO DATA" : `cost ${money(run.cost)}`),
    runUrl(ctx, run.id),
    "",
    `Named in ${m.mentioned} of ${m.answered} answers (${pct(m.score)})${m.avgPosition !== null ? `, average position ${m.avgPosition.toFixed(1)}` : ""}${report.cited ? `; its own site cited ${report.cited}×` : ""}.`,
    `By AI: ${m.byEngine.map((e) => `${ENGINES[e.engine].label} ${e.mentioned}/${e.answered}`).join(", ")}`,
  ];
  if (report.competitors.length) {
    out.push("", "Share of voice (answers that name each business):");
    for (const c of report.competitors.slice(0, 10)) out.push(line(`${c.name}${c.you ? " (you)" : ""}`, `${c.mentions} answers`, pct(c.share), c.avgPosition !== null && `avg position ${c.avgPosition.toFixed(1)}`));
  }
  if (report.sources.length) out.push("", `Most-cited sites (get listed here): ${report.sources.slice(0, 10).map((s) => `${s.domain} ${s.answers}×`).join(", ")}`);
  if (run.status === "running") out.push("", "Not finished: call get_ai_visibility again in a minute.");
  return out.join("\n");
}

/** Work on a check until it's done or the time is up. */
async function push(ctx: AgentCtx, id: string, budgetMs: number): Promise<RunDetail> {
  const d = await db();
  const provider = getAiProvider(ctx.creds);
  const until = Date.now() + budgetMs;
  for (;;) {
    const step = await advanceRun(d, ctx.org, provider, id);
    if (!step) throw new ToolError(`No check with id ${id}.`);
    if (step.run.status !== "running" || step.waitMs > 0 || Date.now() > until) return step;
  }
}

const paid = paidTools({
  id: "ai-visibility",
  title: "Check AI visibility",
  what: "an AI visibility check: each prompt is asked on each chosen AI and the answers are read for the business and its competitors",
  returns: "Returns how often the business is named, by AI, who else is named, and which sites the answers cite. Live checks usually finish in under a minute; call get_ai_visibility if it isn't done.",
  shape,
  estimate: (args) => {
    const input = inputOf(args as Args);
    const e = estimateCost(input.prompts.length, input.engines, input.mode);
    return { usd: e.usd, detail: `Up to: ${e.lines.map((l) => `${ENGINES[l.engine].label} ${input.prompts.length} × ${money(l.each)} = ${money(l.usd)}`).join(", ")}. The real charge is recorded as answers come back.` };
  },
  run: async (args, ctx, estimate) => {
    const d = await db();
    const run = await createRun(d, ctx.org, inputOf(args as Args), getAiProvider(ctx.creds));
    const detail = await push(ctx, run.id, RUN_BUDGET_MS);
    return `${describe(ctx, detail)}\n\n(estimate was ${money(estimate.usd)})`;
  },
});

const list = tool({
  name: "list_ai_visibility",
  title: "List AI visibility checks",
  description: "Free. AI visibility checks already made, newest first. Check this before running a new one.",
  shape: { business: z.string().max(200).optional().describe("Only checks whose business name contains this."), limit: z.number().int().min(1).max(100).default(20) },
  handler: async (args, ctx) => {
    const runs = JSON.parse(await listRuns(await db(), ctx.org)) as AiRun[];
    const name = args.business?.trim().toLowerCase();
    const rows = runs.filter((r) => !name || r.business.name.toLowerCase().includes(name)).slice(0, args.limit);
    if (!rows.length) return "No checks match.";
    return ["id · when · business · named in · status · cost", ...rows.map((r) => line(r.id, day(r.createdAt), r.business.name, r.metrics ? `${r.metrics.mentioned}/${r.metrics.answered}` : "–", r.status, r.provider === "mock" ? "demo" : fmtUsd(r.cost)))].join("\n");
  },
});

const get = tool({
  name: "get_ai_visibility",
  title: "Read an AI visibility check",
  description: "One check's results. If it is still running this first collects what's ready (only answers already paid for), then reports.",
  shape: { id: z.string().regex(SCAN_ID).describe("The check id from run_ai_visibility or list_ai_visibility.") },
  openWorld: true, // a run still going is collected from the provider first
  handler: async (args, ctx) => {
    const d = await db();
    const current = await loadRun(d, ctx.org, args.id);
    if (!current) throw new ToolError(`No check with id ${args.id}.`);
    return describe(ctx, current.run.status === "running" ? await push(ctx, args.id, 15_000) : current);
  },
});

export const aiVisibilityTools: McpTool[] = [...paid, list, get];
