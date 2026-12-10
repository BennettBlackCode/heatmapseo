import { getCloudflareContext } from "@opennextjs/cloudflare";
import { buildReport, type Report } from "@/tools/ai-visibility/analyze";
import { usesQueue } from "@/tools/ai-visibility/engines";
import { ANSWERS_PER_STEP, type AiProvider, type AskRequest, type AskResult } from "@/tools/ai-visibility/providers/provider";
import { newRun, newRunId, pendingAnswers, summarize } from "@/tools/ai-visibility/run";
import type { AiAnswer, AiRun, AiVisibilityInput, AnswerData, AnswerStatus } from "@/tools/ai-visibility/types";
import type { D1 } from "./db";
import { charge } from "./spend";

/**
 * AI visibility runs in D1, and the stepper that moves a run forward.
 *
 * A run can't finish inside one Worker request: a live answer takes up to two
 * minutes and a queued one up to 45. So a run is a row plus one row per answer,
 * and `advanceRun` does one small slice of work each time it is called:
 *
 *   1. post   queued mode: send every waiting scraper prompt to the provider's
 *             queue in one call per engine, and keep the task ids
 *   2. ask    live answers, ANSWERS_PER_STEP at a time
 *   3. collect  fetch queued answers that are ready
 *
 * The open page calls it in a loop (POST …/advance) until the run is done. If
 * the tab closes, nothing is lost: posted tasks keep running at the provider,
 * and the next visit picks the run up where it stopped.
 *
 * To finish runs with no tab open, call `advanceDueRuns` from the Worker's
 * `scheduled` handler (the scheduled-scans cron). It is the same step, so
 * scheduled checks can post to the queue on one tick and collect on the next.
 *
 * Paying twice is the thing to avoid. An answer is claimed in the database
 * before it is asked for, so two tabs (or a tab and the cron) can't both buy
 * it, and a claim that never comes back is marked failed rather than retried.
 */

let ready = false;

/** The database, or null when there is none or migration 0004 hasn't been applied. */
export async function getAiDb(): Promise<D1 | null> {
  let db: D1 | undefined;
  try {
    db = (getCloudflareContext().env as unknown as { DB?: D1 }).DB;
  } catch {
    return null;
  }
  if (!db) return null;
  if (!ready) {
    try {
      await db.prepare("SELECT 1 FROM ai_runs LIMIT 1").first();
      ready = true;
    } catch {
      console.warn("[ai-visibility] D1 is bound but the ai_runs table is missing. Run: wrangler d1 migrations apply DB");
      return null;
    }
  }
  return db;
}

export const NO_DB = "AI visibility needs the database. Run: wrangler d1 migrations apply DB";

/** A live answer is documented at up to 2 minutes; past this the request that claimed it is gone. */
const STALE_CLAIM_MS = 4 * 60_000;
/** The standard queue is documented at up to 45 minutes. */
const QUEUE_DEADLINE_MS = 90 * 60_000;

interface AnswerRow {
  idx: number;
  status: AnswerStatus;
  task_id: string | null;
  cost: number | null;
  error: string | null;
  data: string | null;
}

function toAnswer(run: AiRun, row: AnswerRow): AiAnswer {
  const data = row.data ? (JSON.parse(row.data) as AnswerData) : {};
  return { ...data, i: row.idx, prompt: Math.floor(row.idx / run.engines.length), engine: run.engines[row.idx % run.engines.length], status: row.status, ...(row.error ? { error: row.error } : {}), ...(row.cost != null ? { cost: row.cost } : {}) };
}

export interface RunDetail {
  run: AiRun;
  answers: AiAnswer[];
  report: Report;
}

export async function listRuns(db: D1, orgId: string): Promise<string> {
  const { results } = await db.prepare("SELECT data FROM ai_runs WHERE org_id = ?1 ORDER BY created_at DESC LIMIT 500").bind(orgId).all<{ data: string }>();
  return `[${results.map((r) => r.data).join(",")}]`;
}

async function readAnswers(db: D1, run: AiRun): Promise<AiAnswer[]> {
  const { results } = await db.prepare("SELECT idx, status, task_id, cost, error, data FROM ai_answers WHERE run_id = ? ORDER BY idx").bind(run.id).all<AnswerRow>();
  return results.map((r) => toAnswer(run, r));
}

/** A run's JSON, when it belongs to the workspace. Every entry point below starts here. */
const runRow = (db: D1, orgId: string, id: string) => db.prepare("SELECT data FROM ai_runs WHERE id = ?1 AND org_id = ?2").bind(id, orgId).first<{ data: string }>();

export async function loadRun(db: D1, orgId: string, id: string): Promise<RunDetail | null> {
  const row = await runRow(db, orgId, id);
  if (!row) return null;
  const run = JSON.parse(row.data) as AiRun;
  const answers = await readAnswers(db, run);
  return { run, answers, report: buildReport(run, answers) };
}

const saveRun = (db: D1, run: AiRun) => db.prepare("UPDATE ai_runs SET status = ?2, data = ?3, updated_at = ?4 WHERE id = ?1").bind(run.id, run.status, JSON.stringify(run), new Date().toISOString()).run();

export async function createRun(db: D1, orgId: string, input: Required<AiVisibilityInput>, provider: AiProvider): Promise<AiRun> {
  const run = newRun(newRunId(), input, provider.id);
  await db.prepare("INSERT INTO ai_runs (id, created_at, updated_at, business_key, status, data, org_id) VALUES (?1, ?2, ?2, ?3, ?4, ?5, ?6)").bind(run.id, run.createdAt, run.business.id, run.status, JSON.stringify(run), orgId).run();
  // One statement for every answer row, however many there are.
  await db.prepare("INSERT INTO ai_answers (run_id, idx, status) SELECT ?1, value, 'pending' FROM json_each(?2)").bind(run.id, JSON.stringify(pendingAnswers(run).map((a) => a.i))).run();
  return run;
}

export async function deleteRun(db: D1, orgId: string, id: string) {
  if (!(await runRow(db, orgId, id))) return;
  await db.prepare("DELETE FROM ai_answers WHERE run_id = ?").bind(id).run();
  await db.prepare("DELETE FROM ai_runs WHERE id = ?1 AND org_id = ?2").bind(id, orgId).run();
}

/** Put failed answers back in line. Asking again costs again, so this only runs when someone asks for it. */
export async function retryFailed(db: D1, orgId: string, id: string): Promise<boolean> {
  const row = await runRow(db, orgId, id);
  if (!row) return false;
  const res = await db.prepare("UPDATE ai_answers SET status = 'pending', error = NULL, claim = NULL, claimed_at = NULL, task_id = NULL WHERE run_id = ? AND status = 'failed'").bind(id).run();
  if (res.meta?.changes) await saveRun(db, { ...(JSON.parse(row.data) as AiRun), status: "running" });
  return true;
}

/** Take these answers for this request. Returns the ones it actually got. */
async function claim(db: D1, runId: string, indexes: number[], at: string): Promise<number[]> {
  if (!indexes.length) return [];
  const token = crypto.randomUUID();
  await db.prepare("UPDATE ai_answers SET status = 'running', claim = ?2, claimed_at = ?3 WHERE run_id = ?1 AND status = 'pending' AND idx IN (SELECT value FROM json_each(?4))").bind(runId, token, at, JSON.stringify(indexes)).run();
  const { results } = await db.prepare("SELECT idx FROM ai_answers WHERE run_id = ?1 AND claim = ?2 AND status = 'running'").bind(runId, token).all<{ idx: number }>();
  return results.map((r) => r.idx);
}

/** Record an answer (or its failure). Cost adds up, so a retried answer keeps what its first try cost. */
function settle(db: D1, runId: string, idx: number, result: AskResult) {
  const ok = "data" in result;
  return db
    .prepare("UPDATE ai_answers SET status = ?3, error = ?4, data = ?5, cost = COALESCE(cost, 0) + ?6, claim = NULL WHERE run_id = ?1 AND idx = ?2")
    .bind(runId, idx, ok ? "done" : "failed", ok ? null : result.error.slice(0, 300), ok ? JSON.stringify(result.data) : null, result.cost ?? 0)
    .run();
}

export interface Advance extends RunDetail {
  /** How long the caller should wait before the next step. 0 = there is more to do right now. */
  waitMs: number;
}

export async function advanceRun(db: D1, orgId: string, provider: AiProvider, id: string): Promise<Advance | null> {
  const row = await runRow(db, orgId, id);
  if (!row) return null;
  const run = JSON.parse(row.data) as AiRun;
  const detail = async (r: AiRun, answers: AiAnswer[], waitMs: number): Promise<Advance> => ({ run: r, answers, report: buildReport(r, answers), waitMs });
  if (run.status !== "running") return detail(run, await readAnswers(db, run), 0);
  // A run started on demo data stays demo data, and the other way round.
  if (run.provider !== provider.id) return detail(run, await readAnswers(db, run), 60_000);

  const now = Date.now();
  const iso = new Date(now).toISOString();
  await db.prepare("UPDATE ai_answers SET status = 'failed', error = 'No answer came back', claim = NULL WHERE run_id = ?1 AND status = 'running' AND claimed_at < ?2").bind(id, new Date(now - STALE_CLAIM_MS).toISOString()).run();
  await db.prepare("UPDATE ai_answers SET status = 'failed', error = 'Still in the queue after 90 minutes', claim = NULL WHERE run_id = ?1 AND status = 'queued' AND claimed_at < ?2").bind(id, new Date(now - QUEUE_DEADLINE_MS).toISOString()).run();

  const { results: cells } = await db.prepare("SELECT idx, status, task_id FROM ai_answers WHERE run_id = ? ORDER BY idx").bind(id).all<{ idx: number; status: AnswerStatus; task_id: string | null }>();
  const engineOf = (idx: number) => run.engines[idx % run.engines.length];
  const request = (idx: number): AskRequest => ({ engine: engineOf(idx), prompt: run.prompts[Math.floor(idx / run.engines.length)], business: run.business, area: run.area, at: run.createdAt });
  const waiting = cells.filter((c) => c.status === "pending").map((c) => c.idx);
  // What this step was billed, for the spend ledger (one row per run, added to as it goes).
  let billed = 0;
  const toPost = waiting.filter((idx) => usesQueue(engineOf(idx), run.mode));
  const toAsk = waiting.filter((idx) => !usesQueue(engineOf(idx), run.mode));

  if (toPost.length) {
    const mine = await claim(db, id, toPost, iso);
    for (const engine of run.engines) {
      const batch = mine.filter((idx) => engineOf(idx) === engine);
      if (!batch.length) continue;
      const posted = await provider.post(engine, batch.map((idx) => ({ ...request(idx), tag: String(idx) })));
      // One statement for the whole batch: D1 allows a limited number of queries per request.
      const accepted = posted.filter((p) => p.taskId).map((p) => ({ i: Number(p.tag), t: p.taskId, c: p.cost ?? 0 }));
      billed += posted.reduce((a, p) => a + (p.cost ?? 0), 0);
      if (accepted.length) {
        await db
          .prepare(
            `UPDATE ai_answers SET status = 'queued', claim = NULL,
               task_id = (SELECT json_extract(value, '$.t') FROM json_each(?2) WHERE json_extract(value, '$.i') = ai_answers.idx),
               cost = COALESCE(cost, 0) + (SELECT json_extract(value, '$.c') FROM json_each(?2) WHERE json_extract(value, '$.i') = ai_answers.idx)
             WHERE run_id = ?1 AND idx IN (SELECT json_extract(value, '$.i') FROM json_each(?2))`,
          )
          .bind(id, JSON.stringify(accepted))
          .run();
      }
      for (const p of posted) if (!p.taskId) await settle(db, id, Number(p.tag), { error: p.error ?? "The task wasn't accepted", cost: p.cost });
    }
  } else if (toAsk.length) {
    const mine = await claim(db, id, toAsk.slice(0, ANSWERS_PER_STEP), iso);
    await Promise.all(
      mine.map(async (idx) => {
        const result = await provider.ask(request(idx));
        billed += result.cost ?? 0;
        return settle(db, id, idx, result);
      }),
    );
  } else {
    // Nothing left to start: see which queued answers are ready. A different handful each time, so none is starved.
    const queued = cells.filter((c) => c.status === "queued" && c.task_id).sort(() => Math.random() - 0.5).slice(0, ANSWERS_PER_STEP);
    await Promise.all(
      queued.map(async (c) => {
        const result = await provider.collect(engineOf(c.idx), c.task_id!);
        if (!("pending" in result)) {
          billed += result.cost ?? 0;
          await settle(db, id, c.idx, result);
        }
      }),
    );
  }

  if (provider.id !== "mock") await charge(db, orgId, "ai-visibility", id, billed);
  const answers = await readAnswers(db, run);
  const next = summarize(run, answers);
  await saveRun(db, next);
  const left = (s: AnswerStatus) => answers.some((a) => a.status === s);
  const waitMs = next.status !== "running" ? 0 : left("pending") ? 0 : left("queued") ? (provider.id === "mock" ? 2000 : 15_000) : 3000;
  return detail(next, answers, waitMs);
}

/**
 * Move every unfinished run one step, each with its own workspace's provider.
 * For the Worker's `scheduled` handler. Bounded, so one cron tick stays well
 * inside a Worker's limits. `providerFor` returns null to skip a workspace.
 */
export async function advanceDueRuns(db: D1, providerFor: (orgId: string) => Promise<AiProvider | null>, limit = 5) {
  const { results } = await db.prepare("SELECT id, org_id FROM ai_runs WHERE status = 'running' AND org_id IS NOT NULL ORDER BY updated_at LIMIT ?").bind(limit).all<{ id: string; org_id: string }>();
  for (const r of results) {
    const provider = await providerFor(r.org_id);
    if (provider) await advanceRun(db, r.org_id, provider, r.id);
  }
  return results.length;
}
