/**
 * Reviews runs in D1, and the stepper that moves a run forward.
 *
 * Reviews sit in DataForSEO's queue: about a minute at priority, up to 45 on
 * the standard queue. So a run is a row, and `advanceRun` does one small slice
 * each time it is called:
 *
 *   1. post     send one reviews task per business in a single request (billed)
 *   2. collect  ask for each queued task (free) and keep what has finished
 *
 * The open page calls it in a loop (POST …/advance) until the run is done. If
 * the tab closes nothing is lost: the tasks keep running at DataForSEO and the
 * next visit, or an agent's get_reviews, collects them.
 *
 * Paying twice is the thing to avoid. Posting is claimed in the database first
 * (phase 'new' → 'posting'), so two tabs can't both send the tasks, and a post
 * that never comes back is marked failed rather than sent again.
 *
 * Relative imports and no Next.js: tests run this on Node against an in-memory D1.
 */
import type { ReviewsProvider } from "../../tools/reviews/providers/provider";
import { newRun, newRunId, type normalizeInput } from "../../tools/reviews/run";
import type { ReviewRun } from "../../tools/reviews/types";
import { toSummary } from "../../tools/reviews/velocity";
import type { D1 } from "./d1";
import { charge } from "./spend";

export const NO_REVIEWS_DB = "Reviews need the database. Run: wrangler d1 migrations apply DB";

/** A post that hasn't come back in this long is gone. */
const STALE_POST_MS = 3 * 60_000;
/** Give up on a task still queued after this long. The standard queue is documented at up to 45 minutes. */
const DEADLINE_MS = { fast: 15 * 60_000, standard: 75 * 60_000 } as const;

type Phase = "new" | "posting" | "posted";
interface Row {
  data: string;
  phase: Phase;
  updated_at: string;
  share_token: string | null;
}

export async function listRuns(db: D1, orgId: string): Promise<string> {
  const { results } = await db.prepare("SELECT summary FROM review_runs WHERE org_id = ?1 ORDER BY created_at DESC LIMIT 1000").bind(orgId).all<{ summary: string }>();
  return `[${results.map((r) => r.summary).join(",")}]`;
}

export async function loadRun(db: D1, orgId: string, id: string): Promise<ReviewRun | null> {
  const row = await db.prepare("SELECT data, share_token FROM review_runs WHERE id = ?1 AND org_id = ?2").bind(id, orgId).first<{ data: string; share_token: string | null }>();
  return row ? { ...(JSON.parse(row.data) as ReviewRun), shareToken: row.share_token } : null;
}

function saveRun(db: D1, run: ReviewRun, phase?: Phase) {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { shareToken, ...clean } = run;
  return db
    .prepare(`UPDATE review_runs SET status = ?2, summary = ?3, data = ?4, updated_at = ?5${phase ? ", phase = ?6" : ""} WHERE id = ?1`)
    .bind(...[clean.id, clean.status, JSON.stringify(toSummary(clean)), JSON.stringify(clean), new Date().toISOString(), ...(phase ? [phase] : [])])
    .run();
}

export async function createRun(db: D1, orgId: string, input: ReturnType<typeof normalizeInput>, provider: ReviewsProvider, at?: string): Promise<ReviewRun> {
  const run = newRun(newRunId(), input, provider.id, at);
  await db
    .prepare("INSERT INTO review_runs (id, created_at, updated_at, business_key, status, phase, summary, data, org_id) VALUES (?1, ?2, ?2, ?3, ?4, 'new', ?5, ?6, ?7)")
    .bind(run.id, run.createdAt, run.business.id, run.status, JSON.stringify(toSummary(run)), JSON.stringify(run), orgId)
    .run();
  return run;
}

export async function deleteRun(db: D1, orgId: string, id: string) {
  await db.prepare("DELETE FROM review_runs WHERE id = ?1 AND org_id = ?2").bind(id, orgId).run();
}

/** A finished run's status: done when anything came back, failed when nothing did. */
function settle(run: ReviewRun): ReviewRun {
  if (run.contenders.some((c) => c.status === "pending" || c.status === "queued")) return run;
  const failed = run.contenders.filter((c) => c.status === "failed");
  const notes = failed.map((c) => `${c.name}: ${c.error ?? "no reviews came back"}.`);
  return { ...run, status: run.contenders.some((c) => c.status === "done") ? "done" : "failed", notes };
}

export interface Advance {
  run: ReviewRun;
  /** How long the caller should wait before the next step. */
  waitMs: number;
}

export async function advanceRun(db: D1, orgId: string, provider: ReviewsProvider, id: string, now = Date.now()): Promise<Advance | null> {
  const row = await db.prepare("SELECT data, phase, updated_at, share_token FROM review_runs WHERE id = ?1 AND org_id = ?2").bind(id, orgId).first<Row>();
  if (!row) return null;
  let run: ReviewRun = { ...(JSON.parse(row.data) as ReviewRun), shareToken: row.share_token };
  if (run.status !== "running") return { run, waitMs: 0 };
  // A run started on demo data stays demo data, and the other way round.
  if (run.provider !== provider.id) return { run, waitMs: 60_000 };
  const poll = provider.id === "mock" ? 600 : run.priority === "fast" ? 5000 : 20_000;

  if (row.phase === "new") {
    const claimed = await db.prepare("UPDATE review_runs SET phase = 'posting', updated_at = ?2 WHERE id = ?1 AND phase = 'new'").bind(id, new Date(now).toISOString()).run();
    if (!claimed.meta?.changes) return { run, waitMs: 2000 };
    const postedAt = new Date(now).toISOString();
    try {
      const posted = await provider.post(run.contenders.map((c) => c.ref), run.depth, run.priority);
      const contenders = run.contenders.map((c, i) => {
        const p = posted.find((x) => x.i === i);
        if (!p) return { ...c, status: "failed" as const, error: "DataForSEO didn't accept the task" };
        return p.taskId ? { ...c, status: "queued" as const, taskId: p.taskId, cost: p.cost } : { ...c, status: "failed" as const, cost: p.cost, error: p.error };
      });
      const billed = posted.reduce((s, p) => s + (p.cost || 0), 0);
      run = settle({ ...run, postedAt, contenders, cost: +(run.cost + billed).toFixed(6) });
      if (provider.id !== "mock") await charge(db, orgId, "reviews", run.id, billed, now);
    } catch (e) {
      // Not sent again: whether DataForSEO billed it is unknown, and a second post would be billed for sure.
      const error = e instanceof Error ? e.message : "The request failed";
      run = settle({ ...run, postedAt, contenders: run.contenders.map((c) => ({ ...c, status: "failed" as const, error })) });
    }
    await saveRun(db, run, "posted");
    return { run, waitMs: run.status === "running" ? poll : 0 };
  }

  if (row.phase === "posting") {
    if (now - Date.parse(row.updated_at) < STALE_POST_MS) return { run, waitMs: 3000 };
    run = settle({ ...run, contenders: run.contenders.map((c) => (c.status === "pending" ? { ...c, status: "failed" as const, error: "The reviews request didn't come back" } : c)) });
    await saveRun(db, run, "posted");
    return { run, waitMs: 0 };
  }

  // Posted: collect what is ready. Free, so every queued task is asked each step.
  const late = run.postedAt && now - Date.parse(run.postedAt) > DEADLINE_MS[run.priority];
  const contenders = await Promise.all(
    run.contenders.map(async (c) => {
      if (c.status !== "queued") return c;
      try {
        const got = await provider.collect(c, run.depth);
        if ("data" in got) return { ...c, ...got.data, status: "done" as const, cost: (c.cost ?? 0) + (got.cost ?? 0) };
        if ("error" in got) return { ...c, status: "failed" as const, error: got.error };
      } catch {
        // A dropped connection: ask again next step.
      }
      return late ? { ...c, status: "failed" as const, error: `Still in DataForSEO's queue after ${Math.round(DEADLINE_MS[run.priority] / 60_000)} minutes` } : c;
    }),
  );
  run = settle({ ...run, contenders });
  await saveRun(db, run);
  return { run, waitMs: run.status === "running" ? poll : 0 };
}

/**
 * Move every unfinished run one step, each with its own workspace's provider,
 * for the Worker's `scheduled` handler. `providerFor` returns null to skip one.
 * Bounded, so one cron tick stays well inside a Worker's limits.
 */
export async function advanceDueRuns(db: D1, providerFor: (orgId: string) => Promise<ReviewsProvider | null>, limit = 5) {
  const { results } = await db.prepare("SELECT id, org_id FROM review_runs WHERE status = 'running' AND org_id IS NOT NULL ORDER BY updated_at LIMIT ?").bind(limit).all<{ id: string; org_id: string }>();
  for (const r of results) {
    const provider = await providerFor(r.org_id);
    if (provider) await advanceRun(db, r.org_id, provider, r.id);
  }
  return results.length;
}
