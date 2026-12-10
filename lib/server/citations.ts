import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { CitationProvider } from "@/tools/citations/providers/provider";
import { toSummary } from "@/tools/citations/report";
import { newRun, newRunId, step } from "@/tools/citations/run";
import type { CitationInput, CitationRun } from "@/tools/citations/types";
import type { D1 } from "./db";
import { charge } from "./spend";

/**
 * Citation checks in D1, and the stepper that moves one forward.
 *
 * A check is too big for one Worker request (about 30 queued searches, then a
 * page read per listing found), so it is a row whose JSON `advanceRun` moves on
 * one slice at a time (tools/citations/run.ts). The open page calls it in a
 * loop (POST …/advance) until the check is done; an agent's get_citations does
 * the same. Leaving the page loses nothing: queued searches keep running at the
 * provider and the next call picks the check up where it stopped.
 *
 * Paying twice is the thing to avoid. A step takes a lease on the row first, so
 * two tabs (or a tab and an agent) can't both post the searches or read the
 * same pages, and every step's charge goes to the spend ledger as it happens.
 */

let ready = false;

/** The database, or null when there is none or migration 0008 hasn't been applied. */
export async function getCitationDb(): Promise<D1 | null> {
  let db: D1 | undefined;
  try {
    db = (getCloudflareContext().env as unknown as { DB?: D1 }).DB;
  } catch {
    return null;
  }
  if (!db) return null;
  if (!ready) {
    try {
      await db.prepare("SELECT 1 FROM citation_runs LIMIT 1").first();
      ready = true;
    } catch {
      console.warn("[citations] D1 is bound but the citation_runs table is missing. Run: wrangler d1 migrations apply DB");
      return null;
    }
  }
  return db;
}

export const NO_DB = "Citation checks need the database. Run: wrangler d1 migrations apply DB";

/** A step that never came back (closed tab, crashed request) stops holding the run after this. */
const LEASE_MS = 2 * 60_000;

/** Every check, newest first, as summaries. Stored ready-made, so nothing is parsed here. */
export async function listSummaries(db: D1, orgId: string): Promise<string> {
  const { results } = await db.prepare("SELECT summary FROM citation_runs WHERE org_id = ?1 ORDER BY created_at DESC LIMIT 1000").bind(orgId).all<{ summary: string }>();
  return `[${results.map((r) => r.summary).join(",")}]`;
}

export async function loadRun(db: D1, orgId: string, id: string): Promise<CitationRun | null> {
  const row = await db.prepare("SELECT data, share_token FROM citation_runs WHERE id = ?1 AND org_id = ?2").bind(id, orgId).first<{ data: string; share_token: string | null }>();
  return row ? { ...(JSON.parse(row.data) as CitationRun), shareToken: row.share_token } : null;
}

function saveStatement(db: D1, run: CitationRun, extra = "") {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { shareToken, ...clean } = run;
  const now = new Date().toISOString();
  return db.prepare(`UPDATE citation_runs SET status = ?2, summary = ?3, data = ?4, updated_at = ?5${extra} WHERE id = ?1`).bind(clean.id, clean.status, JSON.stringify(toSummary(clean)), JSON.stringify({ ...clean, updatedAt: now }), now);
}

export async function createRun(db: D1, orgId: string, input: Required<CitationInput>, provider: CitationProvider, extraCost?: { label: string; usd: number }): Promise<CitationRun> {
  const run = newRun(newRunId(), input, provider.id);
  if (extraCost && extraCost.usd > 0) {
    run.costLines = [{ label: extraCost.label, calls: 1, usd: extraCost.usd }];
    run.cost = extraCost.usd;
    run.estimate = +(run.estimate + extraCost.usd).toFixed(4);
  }
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { shareToken, ...clean } = run;
  await db
    .prepare("INSERT INTO citation_runs (id, created_at, updated_at, business_key, status, summary, data, org_id) VALUES (?1, ?2, ?2, ?3, ?4, ?5, ?6, ?7)")
    .bind(run.id, run.createdAt, run.business.id, run.status, JSON.stringify(toSummary(clean)), JSON.stringify(clean), orgId)
    .run();
  return run;
}

export async function deleteRun(db: D1, orgId: string, id: string) {
  await db.prepare("DELETE FROM citation_runs WHERE id = ?1 AND org_id = ?2").bind(id, orgId).run();
}

export interface Advance {
  run: CitationRun;
  /** How long the caller should wait before the next step. 0 = there is more to do right now. */
  waitMs: number;
}

/** Do the next slice of a running check, if no one else is doing it right now. */
export async function advanceRun(db: D1, orgId: string, provider: CitationProvider, id: string): Promise<Advance | null> {
  const current = await loadRun(db, orgId, id);
  if (!current) return null;
  if (current.status !== "running") return { run: current, waitMs: 0 };
  // A check started on demo data stays demo data, and the other way round.
  if (current.provider !== provider.id) return { run: current, waitMs: 60_000 };

  const token = crypto.randomUUID();
  const now = Date.now();
  const took = await db
    .prepare("UPDATE citation_runs SET lease = ?2, lease_at = ?3 WHERE id = ?1 AND status = 'running' AND (lease IS NULL OR lease_at < ?4)")
    .bind(id, token, new Date(now).toISOString(), new Date(now - LEASE_MS).toISOString())
    .run();
  // Someone else is on it: report where it stands and come back shortly.
  if (!took.meta?.changes) return { run: current, waitMs: 3000 };

  // Re-read under the lease: the row may have moved on since the first read.
  const fresh = (await loadRun(db, orgId, id)) ?? current;
  let next: Awaited<ReturnType<typeof step>>;
  try {
    next = await step(fresh, provider);
  } catch (e) {
    await db.prepare("UPDATE citation_runs SET lease = NULL WHERE id = ?1 AND lease = ?2").bind(id, token).run();
    throw e;
  }
  if (provider.id !== "mock") await charge(db, orgId, "citations", id, next.billed);
  await saveStatement(db, next.run, ", lease = NULL").run();
  return { run: { ...next.run, shareToken: fresh.shareToken }, waitMs: next.waitMs };
}

/**
 * Move every unfinished check one step, each with its own workspace's provider,
 * for a Worker `scheduled` handler. Bounded, so one cron tick stays well inside
 * a Worker's limits. `providerFor` returns null to skip a workspace.
 */
export async function advanceDueRuns(db: D1, providerFor: (orgId: string) => Promise<CitationProvider | null>, limit = 2) {
  const { results } = await db.prepare("SELECT id, org_id FROM citation_runs WHERE status = 'running' AND org_id IS NOT NULL ORDER BY updated_at LIMIT ?").bind(limit).all<{ id: string; org_id: string }>();
  for (const r of results) {
    const provider = await providerFor(r.org_id);
    if (provider) await advanceRun(db, r.org_id, provider, r.id);
  }
  return results.length;
}
