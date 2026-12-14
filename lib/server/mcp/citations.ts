/**
 * Citation checks for agents. A check runs in slices (lib/server/citations.ts):
 * run_citations creates it and works on it for up to ~25 seconds (its searches
 * then wait in DataForSEO's queue for a few minutes), and get_citations moves an
 * unfinished check forward again before reporting, the way get_ai_visibility does.
 */
import { z } from "zod";
import { advanceRun, createRun, getCitationDb, listSummaries, loadRun, NO_DB } from "@/lib/server/citations";
import { estimateLines, estimateUsd } from "@/tools/citations/cost";
import { DIRECTORY } from "@/tools/citations/directories";
import { getCitationProvider } from "@/tools/citations/providers";
import { buildReport, FIELD_LABEL, verdictOf } from "@/tools/citations/report";
import { normalizeInput } from "@/tools/citations/run";
import { FIELDS, type CitationRun, type CitationSummary } from "@/tools/citations/types";
import { fmtUsd } from "@/tools/geogrid/grid";
import { SCAN_ID } from "../db";
import { charge } from "../spend";
import { businessShape, DEMO_NOTE, line, money, paidTools, toBusiness, tool, ToolError, type AgentCtx, type McpTool } from "./tool";

const RUN_BUDGET_MS = 25_000;
const day = (iso: string) => new Date(iso).toISOString().slice(0, 10);
const runUrl = (ctx: AgentCtx, id: string) => `${ctx.origin}/tools/citations/${id}`;

const shape = {
  business: businessShape,
  phone: z.string().max(40).optional().describe("The business's current phone number, e.g. (512) 555-0100. Listings are checked against it. Leave out phone and website together to read both from the Google profile (one extra lookup, about $0.0054)."),
  website: z.string().max(300).optional().describe("The business's website, e.g. radiantplumbing.com."),
  name: z.string().max(200).optional().describe("The exact business name listings should show, when it differs from the Google listing's."),
  address: z.string().max(300).optional().describe("The address listings should show, when it differs from the Google listing's."),
  core: z.boolean().default(false).describe("Only the directories that matter most (about 15) instead of every one that fits the business (about 30). Roughly halves the cost."),
};

type Args = { business: z.infer<typeof businessShape>; phone?: string; website?: string; name?: string; address?: string; core: boolean };

function inputOf(a: Args) {
  const business = toBusiness(a.business);
  return normalizeInput({ business, nap: { name: a.name ?? business.name, address: a.address ?? business.address, phone: a.phone ?? "", website: a.website ?? "" }, tier: a.core ? "core" : "all" });
}

async function db() {
  const d = await getCitationDb();
  if (!d) throw new ToolError(NO_DB);
  return d;
}

function describe(ctx: AgentCtx, run: CitationRun): string {
  const r = buildReport(run);
  const out = [
    `Citations: ${run.nap.name}`,
    line(`check ${run.id}`, day(run.createdAt), run.status === "running" ? `running (${run.phase === "search" ? "searching" : "reading listing pages"})` : run.status, run.provider === "mock" ? "DEMO DATA" : `cost ${money(run.cost)}`),
    runUrl(ctx, run.id),
    `Checked against: ${[run.nap.name, run.nap.address, run.nap.phone, run.nap.website].filter(Boolean).join(" | ")}`,
    "",
    `Score ${r.score} of 100. Live on ${r.live} of ${r.checked} directories; ${r.toFix} need fixing, ${r.missing} not listed, ${r.unchecked} can't be checked.`,
    `Details correct (of listings showing them): ${r.fields.map((b) => `${FIELD_LABEL[b.field]} ${b.ok}/${b.ok + b.wrong + b.missing}`).join(", ")}. ${r.fromPage} details read from listing pages, ${r.fromSnippet} from Google snippets.`,
  ];
  const fix = run.listings.filter((l) => verdictOf(l) === "fix");
  if (fix.length) {
    out.push("", "Needs fixing:");
    for (const l of fix) {
      const bad = FIELDS.filter((f) => l.fields?.[f].state === "wrong" || l.fields?.[f].state === "missing").map((f) => (l.fields![f].state === "wrong" ? `${FIELD_LABEL[f]} shows "${l.fields![f].seen}"` : `${FIELD_LABEL[f]} missing`));
      out.push(`- ${DIRECTORY[l.dir]?.name ?? l.dir}: ${bad.join("; ")} · ${l.url ?? ""}`);
    }
  }
  const good = run.listings.filter((l) => verdictOf(l) === "good");
  if (good.length) out.push("", `Correct: ${good.map((l) => DIRECTORY[l.dir]?.name ?? l.dir).join(", ")}`);
  const missing = run.listings.filter((l) => verdictOf(l) === "missing");
  if (missing.length) out.push("", `Not listed (add these): ${missing.map((l) => `${DIRECTORY[l.dir]?.name ?? l.dir}${DIRECTORY[l.dir]?.claim ? ` (${DIRECTORY[l.dir].claim})` : ""}`).join(", ")}`);
  const unchecked = run.listings.filter((l) => verdictOf(l) === "unchecked");
  if (unchecked.length) out.push("", `Can't check: ${unchecked.map((l) => DIRECTORY[l.dir]?.name ?? l.dir).join(", ")}`);
  if (run.others.length) out.push("", "Other sites mentioning the business:", ...run.others.map((o) => `- ${o.domain}${o.phone === "wrong" ? ` (shows another phone: ${o.phoneSeen})` : o.phone === "ok" ? " (phone matches)" : ""} · ${o.url}`));
  if (run.notes.length) out.push("", `Notes: ${run.notes.join(" ")}`);
  if (run.status === "running") out.push("", "Not finished: the searches wait in DataForSEO's queue for a few minutes. Call get_citations again in a minute or two.");
  return out.join("\n");
}

/** Work on a check until it's done, it has to wait, or the time is up. */
async function push(ctx: AgentCtx, id: string, budgetMs: number): Promise<CitationRun> {
  const d = await db();
  const provider = getCitationProvider(ctx.creds);
  const until = Date.now() + budgetMs;
  for (;;) {
    const step = await advanceRun(d, ctx.org, provider, id);
    if (!step) throw new ToolError(`No check with id ${id}.`);
    if (step.run.status !== "running" || step.waitMs > 0 || Date.now() > until) return step.run;
  }
}

const paid = paidTools({
  id: "citations",
  title: "Check citations",
  what: "a citation check: one Google search per directory (Yelp, Facebook, BBB, Angi, Apple Maps…) finds the business's listings, each listing page is read, and its name, address, phone and website are compared with the business's own",
  returns: "Starts the check and returns its id and first progress; the searches take a few minutes in DataForSEO's queue, so call get_citations for the results.",
  shape,
  estimate: (args) => {
    const input = inputOf(args as Args);
    const costed = { category: input.business.category, tier: input.tier, lookup: !input.nap.phone && !input.nap.website };
    return { usd: estimateUsd(costed), detail: `Up to: ${estimateLines(costed).map((l) => `${l.label} ${l.calls} × = ${money(l.usd)}`).join(", ")}. A site: search is billed 5× a plain one. The real charge is recorded as the check runs and is usually lower (pages are only read for listings found).` };
  },
  run: async (args, ctx, estimate) => {
    const d = await db();
    const provider = getCitationProvider(ctx.creds);
    let input = inputOf(args as Args);
    let extra: { label: string; usd: number } | undefined;
    if (!input.nap.phone && !input.nap.website) {
      try {
        const p = await provider.profile(input.business);
        input = normalizeInput({ ...input, nap: { ...input.nap, phone: p.phone, website: p.website } });
        extra = { label: "Google profile", usd: p.cost };
      } catch {}
    }
    const run = await createRun(d, ctx.org, input, provider, extra);
    if (extra && !ctx.demo) await charge(ctx.db, ctx.org, "citations", run.id, extra.usd);
    const now = await push(ctx, run.id, RUN_BUDGET_MS);
    return `${describe(ctx, now)}\n\n(estimate was ${money(estimate.usd)})${ctx.demo ? `\n${DEMO_NOTE}` : ""}`;
  },
});

const list = tool({
  name: "list_citations",
  title: "List citation checks",
  description: "Free. Citation checks already made, newest first: score, live listings, how many need fixing. Check this before running a new one.",
  shape: { business: z.string().max(200).optional().describe("Only checks whose business name contains this."), limit: z.number().int().min(1).max(100).default(20) },
  handler: async (args, ctx) => {
    const runs = JSON.parse(await listSummaries(await db(), ctx.org)) as CitationSummary[];
    const name = args.business?.trim().toLowerCase();
    const rows = runs.filter((r) => !name || r.business.name.toLowerCase().includes(name)).slice(0, args.limit);
    if (!rows.length) return "No checks match.";
    return ["id · when · business · score · live · to fix · status · cost", ...rows.map((r) => line(r.id, day(r.createdAt), r.business.name, r.score, `${r.live}/${r.checked}`, r.toFix, r.status, r.provider === "mock" ? "demo" : fmtUsd(r.cost)))].join("\n");
  },
});

const get = tool({
  name: "get_citations",
  title: "Read a citation check",
  description: "One check's results: every directory with its listing and which of name, address, phone and website are wrong (and what they show), plus other sites that mention the business. If it is still running this first moves it forward (within the estimate agreed when it started), then reports.",
  shape: { id: z.string().regex(SCAN_ID).describe("The check id from run_citations or list_citations.") },
  openWorld: true, // a run still going is collected from the provider first
  handler: async (args, ctx) => {
    const current = await loadRun(await db(), ctx.org, args.id);
    if (!current) throw new ToolError(`No check with id ${args.id}.`);
    return describe(ctx, current.status === "running" ? await push(ctx, args.id, 15_000) : current);
  },
});

export const citationTools: McpTool[] = [...paid, list, get];
