/**
 * Reviews for agents. A run is queued at DataForSEO (lib/server/reviews.ts):
 * run_reviews creates it and works on it for up to ~25 seconds, which is
 * usually enough at priority, and get_reviews collects an unfinished run
 * before reporting, the way get_ai_visibility does.
 */
import { z } from "zod";
import { advanceRun, createRun, listRuns, loadRun, NO_REVIEWS_DB } from "@/lib/server/reviews";
import { getReviewsDb } from "@/lib/server/reviews-db";
import { fmtUsd } from "@/tools/geogrid/grid";
import { getReviewsProvider } from "@/tools/reviews/providers";
import { estimateLines } from "@/tools/reviews/cost";
import { estimateRun, normalizeInput } from "@/tools/reviews/run";
import { DEFAULT_DEPTH, MAX_COMPETITORS, type ReviewRun, type RunSummary } from "@/tools/reviews/types";
import { buildReport, CATCH_MONTHS, fmtHours } from "@/tools/reviews/velocity";
import { SCAN_ID } from "../db";
import { businessShape, line, money, paidTools, toBusiness, tool, ToolError, type AgentCtx, type McpTool } from "./tool";

const RUN_BUDGET_MS = 25_000;
const day = (iso: string) => new Date(iso).toISOString().slice(0, 10);
const pct = (n: number | null) => (n === null ? "–" : `${Math.round(n * 100)}%`);
const runUrl = (ctx: AgentCtx, id: string) => `${ctx.origin}/tools/reviews/${id}`;

const competitorShape = z.object({
  name: z.string().min(1).max(300),
  placeId: z.string().max(200).optional(),
  cid: z.string().max(40).optional(),
  lat: z.number().optional(),
  lng: z.number().optional(),
  address: z.string().max(300).optional(),
  reviews: z.number().optional().describe("Its review count, if known: lowers the estimate for small listings."),
});

const shape = {
  business: businessShape,
  competitors: z.array(competitorShape).min(1).max(MAX_COMPETITORS).describe("Who to compare against, e.g. the top competitors get_scan listed (name and placeId), or listings from find_business."),
  depth: z.number().int().min(10).max(500).default(DEFAULT_DEPTH).describe("Newest reviews read per business, billed per 10. 100 covers about 3 months for a business getting 30 a month."),
  fast: z.boolean().default(true).describe("Priority queue: about a minute. false = the standard queue, half the price, up to 45 minutes."),
};

type Args = { business: z.infer<typeof businessShape>; competitors: z.infer<typeof competitorShape>[]; depth: number; fast: boolean };

const inputOf = (a: Args) => normalizeInput({ business: toBusiness(a.business), competitors: a.competitors, depth: a.depth, priority: a.fast ? "fast" : "standard", competitorSource: "given" });

async function db() {
  const d = await getReviewsDb();
  if (!d) throw new ToolError(NO_REVIEWS_DB);
  return d;
}

function describe(ctx: AgentCtx, run: ReviewRun): string {
  const done = run.contenders.filter((c) => c.status === "done" || c.status === "failed").length;
  const out = [
    `Reviews: ${run.business.name}`,
    line(`run ${run.id}`, day(run.createdAt), run.status === "running" ? `running, ${done} of ${run.contenders.length} businesses in` : run.status, run.provider === "mock" ? "DEMO DATA" : `cost ${money(run.cost)}`),
    runUrl(ctx, run.id),
  ];
  if (run.contenders.some((c) => c.status === "done")) {
    const r = buildReport(run);
    out.push("");
    for (const i of r.insights) out.push(`- ${i.text}`);
    out.push("", `Ranking by reviews per month (last 90 days; ~ = scaled from a shorter sample), months oldest→newest: ${r.months.join(" ")}`);
    r.ranked.forEach((s, n) => {
      if (!s.ok) return out.push(`${n + 1}. ${s.name}${s.you ? " (you)" : ""}: no reviews came back`);
      out.push(
        `${n + 1}. ${line(
          `${s.name}${s.you ? " (you)" : ""}`,
          `${s.perMonth ?? "–"}${s.estimated ? "~" : ""}/mo`,
          s.trend !== null && `${s.trend > 0 ? "+" : ""}${Math.round(s.trend * 100)}% vs prior 90 d`,
          `30 d ${s.in30 ?? `${s.sample}+`}`,
          `reply ${pct(s.replyRate)} in ${fmtHours(s.medianReplyHours)}`,
          `rating ${s.rating ?? "–"} (recent ${s.recentRating?.toFixed(1) ?? "–"})`,
          `${s.total ?? "–"} reviews`,
          s.daysSinceLast !== null && `last ${s.daysSinceLast} d ago`,
          `monthly ${s.monthly.map((m) => m ?? "?").join(" ")}`,
        )}`,
      );
    });
    if (r.needed !== null) out.push("", r.needed === 0 ? "The business has the most reviews." : `To catch ${r.leader?.name} in ${CATCH_MONTHS} months: ${r.needed} reviews a month.`);
    const open = run.contenders.find((c) => c.you)?.recent?.filter((v) => v.r === undefined) ?? [];
    if (open.length) out.push(`Unanswered among its newest reviews: ${open.length}. Newest: ${open.slice(0, 3).map((v) => `${v.s ?? "?"}★ ${day(new Date(v.t * 1000).toISOString())} "${v.text.slice(0, 90)}"`).join("; ")}`);
  }
  if (run.notes.length) out.push("", `Notes: ${run.notes.join(" ")}`);
  if (run.status === "running") out.push("", `Not finished: call get_reviews again in ${run.priority === "fast" ? "a minute" : "a few minutes"}.`);
  return out.join("\n");
}

/** Work on a run until it's done or the time is up. */
async function push(ctx: AgentCtx, id: string, budgetMs: number): Promise<ReviewRun> {
  const d = await db();
  const provider = getReviewsProvider(ctx.creds);
  const until = Date.now() + budgetMs;
  for (;;) {
    const step = await advanceRun(d, ctx.org, provider, id);
    if (!step) throw new ToolError(`No reviews run with id ${id}.`);
    if (step.run.status !== "running" || Date.now() + step.waitMs > until) return step.run;
    await new Promise((r) => setTimeout(r, step.waitMs));
  }
}

const paid = paidTools({
  id: "reviews",
  title: "Compare review velocity",
  what: "a review velocity comparison: the newest Google reviews of the business and each competitor are read and compared",
  returns: "Returns reviews per month and its trend, last 30 days, reply rate and time, recent rating, days since the last review, the reviews a month needed to catch the most-reviewed competitor, and the business's unanswered reviews. Usually done in about a minute; call get_reviews if it isn't.",
  shape,
  estimate: (args) => {
    const input = inputOf(args as Args);
    const lines = estimateLines({ depth: input.depth, priority: input.priority, items: [{ name: input.business.name, reviews: input.business.reviews }, ...input.competitors.map((c) => ({ name: c.name, reviews: c.reviews }))] });
    return { usd: estimateRun(input), detail: `Up to ${input.depth} reviews each at ${input.priority === "fast" ? "$0.0015" : "$0.00075"} per 10: ${lines.map((l) => `${l.label} ${money(l.usd)}`).join(", ")}. Billed per 10 reviews actually returned, so usually lower.` };
  },
  run: async (args, ctx, estimate) => {
    const run = await createRun(await db(), ctx.org, inputOf(args as Args), getReviewsProvider(ctx.creds));
    return `${describe(ctx, await push(ctx, run.id, RUN_BUDGET_MS))}\n\n(estimate was ${money(estimate.usd)})`;
  },
});

const list = tool({
  name: "list_reviews",
  title: "List review velocity runs",
  description: "Free. Review velocity runs already made, newest first. Check this before running a new one.",
  shape: { business: z.string().max(200).optional().describe("Only runs whose business name contains this."), limit: z.number().int().min(1).max(100).default(20) },
  handler: async (args, ctx) => {
    const runs = JSON.parse(await listRuns(await db(), ctx.org)) as RunSummary[];
    const name = args.business?.trim().toLowerCase();
    const rows = runs.filter((r) => !name || r.business.name.toLowerCase().includes(name)).slice(0, args.limit);
    if (!rows.length) return "No runs match.";
    return ["id · when · business · reviews/month · fastest competitor · place · status · cost", ...rows.map((r) => line(r.id, day(r.createdAt), r.business.name, r.velocity ?? "–", r.rivalVelocity ?? "–", r.place ? `${r.place} of ${r.businesses}` : "–", r.status, r.provider === "mock" ? "demo" : fmtUsd(r.cost)))].join("\n");
  },
});

const get = tool({
  name: "get_reviews",
  title: "Read a review velocity run",
  description: "One run's results. If it is still running this first collects what's ready (free: the reviews are already paid for), then reports.",
  shape: { id: z.string().regex(SCAN_ID).describe("The run id from run_reviews or list_reviews.") },
  openWorld: true, // a run still going is collected from the provider first
  handler: async (args, ctx) => {
    const current = await loadRun(await db(), ctx.org, args.id);
    if (!current) throw new ToolError(`No reviews run with id ${args.id}.`);
    return describe(ctx, current.status === "running" ? await push(ctx, args.id, 15_000) : current);
  },
});

export const reviewsTools: McpTool[] = [...paid, list, get];
