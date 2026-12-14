/**
 * Runs repeating scans on the server. Called by the Worker's cron trigger
 * (custom-worker.ts `scheduled`), never by an HTTP route.
 *
 * A scheduled scan uses DataForSEO's queued mode, which costs 30% of Live but
 * answers minutes later, so one scan is spread over several ticks:
 *
 *   tick 1   a schedule is due: create the scan ("running", `queued`) and one
 *            scan_tasks row per grid point, then post the points, 100 per call
 *   tick 2+  ask which tasks are ready, fetch them, fold them into the scan with
 *            the same mergeResults the browser runner uses, delete their rows
 *   last     no rows left: the scan is closed with finishScan, exactly as a
 *            browser-run scan is. Nothing about it says where it ran.
 *
 * Every step is safe to repeat. A tick that dies half way loses nothing: rows
 * only leave scan_tasks in the transaction that writes their result.
 *
 * ── Worker limits this is built for ──
 * (developers.cloudflare.com/workers/platform/limits, checked 2026-11-30)
 *
 *   Subrequests per invocation: 50 on Workers Free, 10,000 on Paid. D1 queries
 *     count. Every fetch and query below is counted against a budget, 40 by
 *     default so the Free plan works; a tick stops starting work when it runs
 *     low and the next tick carries on. A 9×9 scan takes about 4 ticks on that
 *     budget, a 21×21 about 18. On Paid, set SCHEDULER_SUBREQUESTS (e.g. 1000)
 *     and any scan is collected in one or two ticks.
 *     Which plan the hosted account is on could not be read from the API
 *     (2026-11-30), so the default assumes Free.
 *   Simultaneous connections: 6. Fetches run 5 at a time.
 *   CPU: 10 ms on Free, 30 s on Paid. Parsing ~30 task results (30 KB each) and
 *     one scan fits Paid with room to spare. Free's 10 ms is tight for depth 100
 *     or a 21×21 grid; lower SCHEDULER_SUBREQUESTS if ticks get cut off.
 *   Wall time: 15 min per cron invocation. A tick stops fetching after 60 s.
 *
 * DataForSEO: 2,000 calls/min and 30 at once overall, tasks_ready 20/min. One
 * tick makes one tasks_ready call and stays far below the rest.
 *
 * ── Also used outside the cron ──
 * A scan an agent asks for over MCP is run the same way: `queuedScan` builds
 * it, and the MCP tool calls `runScheduler` once straight away so the points
 * are posted without waiting for the next tick (lib/server/mcp/geogrid.ts).
 *
 * ── Sources ──
 * A scan reads Google Maps or the 3-pack on Google Search (DataForSEO Local Finder,
 * top 10 only), on desktop or mobile. Both live in the scan's JSON. The two sources are separate DataForSEO
 * endpoints, so points are posted per source and tasks_ready is asked per source.
 * A schedule may name both: each run then makes one scan per source, in one run.
 *
 * ── Workspaces ──
 * One tick serves every workspace. Each schedule, scan and task row carries its
 * workspace's org_id, and each workspace's points are posted and collected with
 * its own keys (lib/server/tenant.ts workspaceCreds: a Lifetime workspace's
 * saved DataForSEO key, the platform key for a free one) and charged to its own
 * ledger under its own cap. A workspace's keys and budget are read once a tick.
 *
 * ── Money ──
 * Every post is written to the workspace's spend ledger, and a run that would
 * pass its monthly cap is not posted: its scan is closed with every point
 * marked failed for that reason (lib/server/spend.ts).
 */
import { activePoints, depthFor, estimateCost } from "../../tools/geogrid/grid";
import { createDataForSeoQueue, MAX_TASKS_PER_POST, type QueuedResult, type RankQueue } from "../../tools/geogrid/providers/dataforseo";
import { mockRank } from "../../tools/geogrid/providers/mock";
import { failedResults, finishScan, mergeResults, newScan, parseSources, scanOrder, sourceOf } from "../../tools/geogrid/scan";
import { nextRunAfter } from "../../tools/geogrid/schedule";
import type { Business, Device, GridSpec, PointRanking, RepeatRule, Scan, ScanSource, Schedule } from "../../tools/geogrid/types";
import { scanUpsert, type D1, type D1Statement } from "./d1";
import { can, scanUnits, type Allowance, type Plan } from "./entitlements";
import { capMessage, chargeManyStatement, readBudget, scanTool, type Budget } from "./spend";
import { claimScan, loadOrg, returnAllowance, workspaceCreds, type ProviderEnv, type ScanKey, type ScanKeys } from "./tenant";

export interface SchedulerEnv extends ProviderEnv {
  DB?: D1;
  /** Subrequests one tick may use. Default 40 (Workers Free allows 50). */
  SCHEDULER_SUBREQUESTS?: string;
}

const DEFAULT_BUDGET = 40;
/** Kept back for the final writes of a tick. */
const RESERVE = 2;
const CONCURRENCY = 5;
const SOFT_DEADLINE_MS = 60_000;
/** Longer than any tick can run, so two ticks never work at once. */
const LEASE_S = 15 * 60;
const MAX_STARTS_PER_TICK = 3;
/** Times one point is posted before it is marked failed. Every post is billed. */
const MAX_ATTEMPTS = 2;
/** Calls that may fail outright (network, login, balance) before a point is marked failed. */
const MAX_TRIES = 5;
/** Don't ask for results sooner than this after posting; the queue averages minutes. */
const READY_AFTER_S = 45;
/** tasks_ready lists 1,000 tasks for the whole account. A task this old that isn't on it is asked for directly. */
const DIRECT_AFTER_S = 15 * 60;
/** Still not done after this long: post it again, or fail it. DataForSEO aims for 45 minutes at worst. */
const GIVE_UP_S = 3 * 3600;

interface ScheduleRow {
  id: string;
  org_id: string;
  keyword: string;
  business: string;
  grid: string;
  depth: number;
  zoom: number;
  rule: string;
  tz: string;
  next_run_at: number;
  /** JSON array of sources (migration 0007). */
  sources: string | null;
  device: string | null;
}

interface TaskRow {
  scan_id: string;
  org_id: string;
  i: number;
  lat: number;
  lng: number;
  state: "todo" | "posted" | "failed";
  task_id: string | null;
  attempts: number;
  tries: number;
  cost: number;
  error: string | null;
  posted_at: number | null;
}

export interface TickReport {
  /** Why the tick did nothing, when it did nothing. */
  skipped?: string;
  started: string[];
  posted: number;
  collected: number;
  finished: string[];
  subrequests: number;
  errors: string[];
}

const shortId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 10);
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** DataForSEO echoes this back, which makes a stray task traceable to its scan and point. */
const tagOf = (scanId: string, i: number) => `heatmapseo:${scanId}:${i}`;

/**
 * The statements that create a scan the server runs.
 *
 *   real data   the scan, marked `queued`, and one scan_tasks row per grid point
 *               for the ticks to post and collect
 *   demo data   the finished scan: it is generated here, there is no queue
 *   `refuse`    the scan, closed at once with every point failed for that reason
 *               (the monthly spend cap), so the run that didn't happen is on record
 */
export function queuedScan(db: D1, orgId: string, args: { id: string; runId?: string; business: Business; keyword: string; grid: GridSpec; depth: number; zoom: number; source?: ScanSource; device?: Device; schedule?: Schedule; mock: boolean; now: number; refuse?: string; key?: ScanKey }): { scan: Scan; statements: D1Statement[] } {
  const createdAt = new Date(args.now).toISOString();
  let scan: Scan = {
    ...newScan({ id: args.id, runId: args.runId ?? args.id, business: args.business, keyword: args.keyword, grid: args.grid, depth: args.depth, zoom: args.zoom, provider: args.mock ? "mock" : "dataforseo", source: args.source, device: args.device, schedule: args.schedule, createdAt }),
    queued: true,
    ...(args.key && !args.mock && !args.refuse ? { key: args.key } : {}),
  };
  if (args.refuse) {
    scan = finishScan(mergeResults(scan, failedResults(scanOrder(scan), args.refuse)));
    return { scan, statements: [scanUpsert(db, orgId, scan, createdAt)] };
  }
  if (args.mock) {
    scan = finishScan(mergeResults(scan, mockRank({ business: scan.business, keyword: scan.keyword, points: activePoints(scan.grid), depth: scan.depth, at: scan.createdAt, source: scan.source, device: scan.device })));
    return { scan, statements: [scanUpsert(db, orgId, scan, createdAt)] };
  }
  const points = scanOrder(scan).map(({ i, lat, lng }) => ({ i, lat, lng }));
  return {
    scan,
    statements: [
      scanUpsert(db, orgId, scan, createdAt),
      db.prepare("INSERT INTO scan_tasks (scan_id, org_id, i, lat, lng, created_at) SELECT ?1, ?4, json_extract(value, '$.i'), json_extract(value, '$.lat'), json_extract(value, '$.lng'), ?2 FROM json_each(?3)").bind(args.id, Math.floor(args.now / 1000), JSON.stringify(points), orgId),
    ],
  };
}

/** `now` and `testQueue` exist for tests: a fixed clock, and a stand-in for DataForSEO. */
export async function runScheduler(env: SchedulerEnv, now = Date.now(), testQueue?: RankQueue): Promise<TickReport> {
  const report: TickReport = { started: [], posted: 0, collected: 0, finished: [], subrequests: 0, errors: [] };
  const db = env.DB;
  if (!db) return { ...report, skipped: "no database" };

  const budget = Math.max(12, Math.round(Number(env.SCHEDULER_SUBREQUESTS)) || DEFAULT_BUDGET);
  const deadline = Date.now() + SOFT_DEADLINE_MS;
  const nowS = Math.floor(now / 1000);
  const left = () => budget - RESERVE - report.subrequests;
  const spend = (n = 1) => void (report.subrequests += n);

  // One cheap query decides whether there is anything to do. Most ticks end here.
  let todo: { due: number; tasks: number; stuck: number } | null;
  try {
    spend();
    todo = await db
      .prepare(
        `SELECT (SELECT COUNT(*) FROM schedules WHERE active = 1 AND next_run_at <= ?1) AS due,
                (SELECT COUNT(*) FROM scan_tasks) AS tasks,
                (SELECT COUNT(*) FROM scans WHERE status = 'running' AND json_extract(data, '$.queued') = 1 AND id NOT IN (SELECT scan_id FROM scan_tasks)) AS stuck`,
      )
      .bind(nowS)
      .first();
  } catch {
    return { ...report, skipped: "the schedules tables are missing (run the D1 migrations)" };
  }
  if (!todo || (!todo.due && !todo.tasks && !todo.stuck)) return { ...report, skipped: "nothing due" };

  spend();
  const lease = await db.prepare("UPDATE scheduler_lock SET until = ?1 WHERE id = 1 AND until < ?2").bind(nowS + LEASE_S, nowS).run();
  if (!lease.meta?.changes) return { ...report, skipped: "another tick is running" };

  /** One workspace's keys and budget, read once a tick. */
  interface Org {
    id: string;
    plan: Plan;
    mock: boolean;
    /** The keys its scans may run on: included scans on the platform's first, then its own (claimScan). */
    keys: ScanKeys;
    /**
     * Where a scan's points are posted, by the scan's `key`. `account` is the DataForSEO login:
     * workspaces on the platform key share one, and one tasks_ready list.
     */
    lanes: Partial<Record<ScanKey, { queue: RankQueue; account: string }>>;
    /** The lane for scans made before scans recorded their key. */
    fallback: ScanKey;
    /** The monthly cap and what is spent, for runs on its own key (or all runs, when the platform's is all it has). `ledger` is false before migration 0005, and then nothing is capped or recorded. */
    money: Budget;
    /** What the scans started in this tick will cost, on top of `money`. */
    committed: number;
  }
  /** The lane a scan's points go to, or null when that key is gone. */
  const laneOf = (org: Org, key: string | null | undefined) => org.lanes[key === "platform" || key === "own" ? key : org.fallback] ?? null;
  const orgs = new Map<string, Promise<Org>>();
  const queues = new Map<string, RankQueue>();
  const orgOf = (id: string) => {
    let org = orgs.get(id);
    if (!org) {
      org = (async (): Promise<Org> => {
        spend(3);
        const plan = (await loadOrg(db, id))?.plan ?? "free";
        const got = await workspaceCreds(db, env, id, plan);
        const creds = got.creds;
        // Tests post to a stand-in queue: a workspace with no key gets a pretend one of its own.
        const keys: ScanKeys = testQueue && got.keys.demo && !got.stored.demo ? { own: { login: "test", password: "" }, demo: false } : got.keys;
        const mock = keys.demo;
        const lanes: Org["lanes"] = {};
        for (const k of ["platform", "own"] as const) {
          const dfs = keys[k];
          if (!dfs) continue;
          const account = testQueue ? "test" : dfs.login;
          const queue = queues.get(account) ?? testQueue ?? createDataForSeoQueue(dfs.login, dfs.password);
          queues.set(account, queue);
          lanes[k] = { queue, account };
        }
        const money = mock ? { capUsd: null, spentUsd: 0, pendingUsd: 0, ledger: false } : await readBudget(db, { id, plan, creds }, now);
        return { id, plan, mock, keys, lanes, fallback: creds.source === "platform" ? "platform" : "own", money, committed: 0 };
      })();
      orgs.set(id, org);
    }
    return org;
  };

  try {
    if (todo.due) await startDue();
    await postTodo();
    if (todo.tasks || report.posted) await collect();
    if (todo.stuck && left() >= 3) await closeStuck();
  } catch (e) {
    report.errors.push(message(e));
  } finally {
    report.subrequests++;
    await db.prepare("UPDATE scheduler_lock SET until = 0 WHERE id = 1").run().catch(() => undefined);
  }
  return report;

  /** Create the scan for every schedule that is due, and move each schedule on to its next run. */
  async function startDue() {
    spend();
    const { results } = await db!
      .prepare("SELECT id, org_id, keyword, business, grid, depth, zoom, rule, tz, next_run_at, sources, device FROM schedules WHERE active = 1 AND next_run_at <= ?1 ORDER BY next_run_at LIMIT ?2")
      .bind(nowS, MAX_STARTS_PER_TICK)
      .all<ScheduleRow>();
    for (const row of results) {
      if (left() < 9) return;
      try {
        const org = await orgOf(row.org_id);
        // A plan without repeating scans: pause the rule rather than run it.
        if (!can(org.plan, "schedules")) {
          spend();
          await db!.prepare("UPDATE schedules SET active = 0, updated_at = ?2 WHERE id = ?1").bind(row.id, new Date(now).toISOString()).run();
          report.errors.push(`schedule ${row.id}: paused, the workspace's plan has no repeating scans`);
          continue;
        }
        const mock = org.mock;
        const money = org.money;
        const committed = org.committed;
        const rule = JSON.parse(row.rule) as RepeatRule;
        const grid = JSON.parse(row.grid) as GridSpec;
        // One scan per source the rule was saved with: Google Maps, the 3-pack, or both.
        const sources: ScanSource[] = parseSources(row.sources ? JSON.parse(row.sources) : "maps");
        const device: Device = "mobile"; // every scan reads mobile results
        // The run goes on the plan's included scans (our key) while they last, then the workspace's own key.
        // No scans left, or over the monthly cap: the run is skipped, and says so in the scans it would have made.
        const need = mock ? 0 : sources.reduce((sum, source) => sum + estimateCost(activePoints(grid).length, 1, depthFor(source, row.depth), "queued", source).usd, 0);
        const units = scanUnits(activePoints(grid).length) * sources.length;
        let refuse: string | null = null;
        let claimed: { key: ScanKey; allowance: Allowance } | null = null;
        if (!mock) {
          spend(2);
          const claim = await claimScan(db!, row.org_id, org.plan, org.keys, units, grid.size, now);
          if ("refusal" in claim) refuse = claim.refusal;
          else {
            claimed = claim;
            // Included scans for a workspace that also has its own key are bounded by their count; otherwise the cap applies.
            if (!(claim.key === "platform" && org.keys.own)) refuse = capMessage({ ...money, pendingUsd: money.pendingUsd + committed }, need);
            if (refuse) {
              await returnAllowance(db!, row.org_id, claim.allowance, units, now).catch(() => undefined);
              claimed = null;
            }
          }
        }
        if (refuse) report.errors.push(`schedule ${row.id}: ${refuse}`);
        else if (claimed?.key !== "platform" || !org.keys.own) org.committed += need;
        // One scan per source, started together as one run.
        const runId = shortId();
        const made = sources.map((source, n) => queuedScan(db!, row.org_id, { id: n ? shortId() : runId, runId, business: JSON.parse(row.business) as Business, keyword: row.keyword, grid, depth: depthFor(source, row.depth), zoom: row.zoom, source, device, schedule: { ...rule, tz: row.tz }, mock, now, refuse: refuse ?? undefined, key: claimed?.key }));
        const id = made[0].scan.id;
        for (const m of made) if (m.scan.status !== "running") report.finished.push(m.scan.id);
        const statements = made.flatMap((m) => m.statements);
        // A missed run is not made up for: the next one is the first still ahead of us.
        const next = Math.floor(nextRunAfter(rule, row.tz, now) / 1000);
        const advance = db!.prepare("UPDATE schedules SET next_run_at = ?1, last_scan_id = ?2, last_run_at = ?3, updated_at = ?4 WHERE id = ?5 AND next_run_at = ?6").bind(next, id, nowS, made[0].scan.createdAt, row.id, row.next_run_at);
        spend(statements.length + 1);
        try {
          await db!.batch([...statements, advance]);
        } catch (e) {
          if (claimed) await returnAllowance(db!, row.org_id, claimed.allowance, units, now).catch(() => undefined);
          throw e;
        }
        for (const m of made) report.started.push(m.scan.id);
      } catch (e) {
        report.errors.push(`schedule ${row.id}: ${message(e)}`);
      }
    }
  }

  /**
   * Send waiting points to DataForSEO, up to 100 per call, each workspace's with
   * its own key, and record each task id and what it cost. A workspace with no
   * key any more (removed after the scan was queued) has its points failed.
   */
  async function postTodo() {
    // A call, the write that records it and its line in the spend ledger: 3 each, after 1 for the read.
    const calls = Math.min(20, Math.floor((left() - 1) / 3));
    if (calls < 1) return;
    spend();
    const { results } = await db!
      .prepare(
        `SELECT t.scan_id, t.org_id, t.i, t.lat, t.lng, t.attempts, t.tries, s.keyword, json_extract(s.data, '$.depth') AS depth, json_extract(s.data, '$.zoom') AS zoom,
                COALESCE(json_extract(s.data, '$.source'), 'maps') AS source, COALESCE(json_extract(s.data, '$.device'), 'desktop') AS device, json_extract(s.data, '$.key') AS key
         FROM scan_tasks t JOIN scans s ON s.id = t.scan_id AND s.org_id = t.org_id WHERE t.state = 'todo' ORDER BY t.created_at, t.scan_id LIMIT ?1`,
      )
      .bind(calls * MAX_TASKS_PER_POST)
      .all<TaskRow & { keyword: string; depth: number; zoom: number; source: string; device: string; key: string | null }>();
    if (!results.length) return;

    // One call holds one workspace's points for one key and one source: Maps and Local Pack are separate endpoints.
    const chunks: { org: string; key: string | null; source: ScanSource; rows: typeof results }[] = [];
    for (const org of [...new Set(results.map((t) => t.org_id))]) {
      for (const key of [...new Set(results.filter((t) => t.org_id === org).map((t) => t.key ?? null))]) {
        for (const source of ["maps", "pack"] as const) {
          const rows = results.filter((t) => t.org_id === org && (t.key ?? null) === key && sourceOf({ source: t.source as ScanSource }) === source);
          for (let at = 0; at < rows.length; at += MAX_TASKS_PER_POST) chunks.push({ org, key, source, rows: rows.slice(at, at + MAX_TASKS_PER_POST) });
        }
      }
    }

    const broken = new Set<string>();
    for (let c = 0; c < chunks.length && c < calls && Date.now() < deadline; c++) {
      const { org: orgId, key, source, rows: chunk } = chunks[c];
      if (broken.has(`${orgId}|${key}`) || left() < 4) continue;
      const org = await orgOf(orgId);
      const lane = laneOf(org, key);
      const changes: Partial<TaskRow>[] = [];
      const billed = new Map<string, number>();
      if (!lane) {
        const error = "This workspace has no DataForSEO key, so the point wasn't sent";
        for (const t of chunk) changes.push({ scan_id: t.scan_id, i: t.i, state: "failed", task_id: null, attempts: t.attempts, tries: t.tries, cost: 0, error });
        spend();
        await writeTasks(changes).run();
        continue;
      }
      const q = lane.queue;
      spend();
      try {
        const posted = await q.post(chunk.map((t) => ({ tag: tagOf(t.scan_id, t.i), keyword: t.keyword, lat: t.lat, lng: t.lng, depth: t.depth, zoom: t.zoom, device: t.device === "mobile" ? "mobile" : "desktop" })), source);
        chunk.forEach((t, n) => {
          const p = posted[n];
          const attempts = t.attempts + 1;
          if (p.cost) billed.set(t.scan_id, (billed.get(t.scan_id) ?? 0) + p.cost);
          if (p.id) {
            report.posted++;
            changes.push({ scan_id: t.scan_id, i: t.i, state: "posted", task_id: p.id, attempts, tries: 0, cost: p.cost ?? 0, error: null, posted_at: nowS });
          } else changes.push({ scan_id: t.scan_id, i: t.i, state: attempts >= MAX_ATTEMPTS ? "failed" : "todo", task_id: null, attempts, tries: 0, cost: p.cost ?? 0, error: p.error ?? "DataForSEO refused the task" });
        });
      } catch (e) {
        // The whole call failed (network, login, balance). Nothing was billed; try again next tick, a few times.
        const error = message(e);
        report.errors.push(`task_post: ${error}`);
        broken.add(`${orgId}|${key}`);
        for (const t of chunk) changes.push({ scan_id: t.scan_id, i: t.i, state: t.tries + 1 >= MAX_TRIES ? "failed" : "todo", task_id: null, attempts: t.attempts, tries: t.tries + 1, cost: 0, error });
      }
      // The task ids and what they cost go in together: a post is never recorded without its charge.
      const statements = [writeTasks(changes)];
      // Included scans on our key are recorded apart ("geogrid:ours"), so they never count toward the workspace's own cap.
      if (org.money.ledger && billed.size) statements.push(chargeManyStatement(db!, orgId, scanTool((key ?? org.fallback) as ScanKey), [...billed].map(([ref, usd]) => ({ ref, usd })), now));
      spend(statements.length);
      await db!.batch(statements);
    }
  }

  /** One statement updates any number of task rows. `cost` is added to what the row already has. */
  function writeTasks(changes: Partial<TaskRow>[]) {
    const field = (name: string) => `json_extract(value, '$.${name}') AS ${name}`;
    return db!
      .prepare(
        `UPDATE scan_tasks SET state = j.state, task_id = j.task_id, attempts = j.attempts, tries = j.tries, error = j.error,
                cost = scan_tasks.cost + j.cost, posted_at = COALESCE(j.posted_at, scan_tasks.posted_at)
         FROM (SELECT ${["scan_id", "i", "state", "task_id", "attempts", "tries", "error", "cost", "posted_at"].map(field).join(", ")} FROM json_each(?1)) AS j
         WHERE scan_tasks.scan_id = j.scan_id AND scan_tasks.i = j.i`,
      )
      .bind(JSON.stringify(changes));
  }

  /** Fetch finished tasks and fold them into their scans. Closes a scan when its last point is in. */
  async function collect() {
    if (left() < 6) return;
    spend(3);
    // Tasks whose scan was deleted have nowhere to go.
    await db!.prepare("DELETE FROM scan_tasks WHERE scan_id NOT IN (SELECT id FROM scans)").run();
    const counts = new Map((await db!.prepare("SELECT scan_id, COUNT(*) AS n FROM scan_tasks GROUP BY scan_id").all<{ scan_id: string; n: number }>()).results.map((r) => [r.scan_id, r.n]));
    const { results: rows } = await db!
      .prepare(
        `SELECT t.scan_id, t.org_id, t.i, t.state, t.task_id, t.attempts, t.tries, t.cost, t.error, t.posted_at, COALESCE(json_extract(s.data, '$.source'), 'maps') AS source, json_extract(s.data, '$.key') AS key
         FROM scan_tasks t JOIN scans s ON s.id = t.scan_id AND s.org_id = t.org_id WHERE t.state IN ('posted', 'failed') ORDER BY t.created_at, t.scan_id LIMIT 5000`,
      )
      .all<TaskRow & { source: string; key: string | null }>();
    if (!rows.length) return;

    const age = (t: TaskRow) => nowS - (t.posted_at ?? nowS);
    /** Ready task ids per DataForSEO account. tasks_ready is per endpoint and per account: ask once for each that has tasks old enough to be done. */
    const readyBy = new Map<string, Set<string>>();
    const asked = new Set<string>();
    for (const orgId of [...new Set(rows.map((t) => t.org_id))]) {
      if (left() < 8) break;
      const org = await orgOf(orgId);
      for (const scanKey of [...new Set(rows.filter((t) => t.org_id === orgId).map((t) => t.key ?? null))]) {
        const lane = laneOf(org, scanKey);
        if (!lane) continue;
        const ready = readyBy.get(lane.account) ?? new Set<string>();
        readyBy.set(lane.account, ready);
        for (const source of ["maps", "pack"] as const) {
          const key = `${lane.account}|${source}`;
          if (asked.has(key) || !rows.some((t) => t.org_id === orgId && (t.key ?? null) === scanKey && t.state === "posted" && age(t) >= READY_AFTER_S && sourceOf({ source: t.source as ScanSource }) === source)) continue;
          asked.add(key);
          spend();
          try {
            for (const t of await lane.queue.ready(source)) ready.add(t.id);
          } catch (e) {
            report.errors.push(`tasks_ready: ${message(e)}`);
          }
        }
      }
    }

    const byScan = new Map<string, typeof rows>();
    for (const t of rows) byScan.set(t.scan_id, [...(byScan.get(t.scan_id) ?? []), t]);

    // Oldest scan first, so one scan finishes before the next one starts filling.
    for (const [scanId, tasks] of byScan) {
      // Reading the scan and writing it back takes 4; anything above that is tasks to fetch.
      if (left() < 5 || Date.now() > deadline) return;
      const orgId = tasks[0].org_id;
      const known = orgs.has(orgId);
      if (!known && left() < 8) return;
      const org = await orgOf(orgId);
      const lane = laneOf(org, tasks[0].key);
      const q = lane?.queue ?? null;
      const ready = (lane && readyBy.get(lane.account)) || new Set<string>();
      const failed = tasks.filter((t) => t.state === "failed");
      const posted = tasks.filter((t) => t.state === "posted");
      const expired = posted.filter((t) => !ready.has(t.task_id ?? "") && age(t) >= GIVE_UP_S);
      const fetchable = q ? posted.filter((t) => ready.has(t.task_id ?? "") || (age(t) >= DIRECT_AFTER_S && age(t) < GIVE_UP_S)).slice(0, left() - 4) : [];
      if (!failed.length && !expired.length && !fetchable.length) continue;

      spend();
      const stored = await db!.prepare("SELECT data FROM scans WHERE id = ?1 AND org_id = ?2").bind(scanId, orgId).first<{ data: string }>();
      if (!stored) continue; // deleted a moment ago; its tasks are swept next tick
      const before = JSON.parse(stored.data) as Scan;

      const results: PointRanking[] = failed.map((t) => ({ i: t.i, places: [], error: t.error ?? "Failed", cost: t.cost }));
      const changes: Partial<TaskRow>[] = [];
      /** The task is lost: post the point again if it has attempts left, otherwise it failed. */
      const retryOrFail = (t: TaskRow, error: string, resubmit = true) => {
        if (resubmit && t.attempts < MAX_ATTEMPTS) changes.push({ scan_id: t.scan_id, i: t.i, state: "todo", task_id: null, attempts: t.attempts, tries: 0, cost: 0, error });
        else results.push({ i: t.i, places: [], error, cost: t.cost });
      };
      for (const t of expired) retryOrFail(t, "DataForSEO didn't return this point in time");

      if (fetchable.length) {
        const got = await pool(fetchable, (t) => q!.get(t.task_id!, before.depth, sourceOf(before)));
        spend(got.filter((g) => g !== undefined).length);
        fetchable.forEach((t, n) => {
          const g = got[n];
          if (g === undefined) return; // out of time: next tick
          if (g instanceof Error) {
            // The call failed, not the task. Leave it for the next tick, a few times.
            if (t.tries + 1 >= MAX_TRIES) retryOrFail(t, g.message);
            else changes.push({ scan_id: t.scan_id, i: t.i, state: "posted", task_id: t.task_id, attempts: t.attempts, tries: t.tries + 1, cost: 0, error: g.message });
          } else if (g.state === "done") {
            report.collected++;
            results.push({ i: t.i, places: g.places, cost: t.cost });
          } else if (g.state === "failed") retryOrFail(t, g.error, g.resubmit);
          // "pending": still in the queue, ask again next tick.
        });
      }
      if (!results.length && !changes.length) continue;

      let scan = mergeResults(before, results);
      const remaining = (counts.get(scanId) ?? tasks.length) - results.length;
      if (remaining <= 0) {
        scan = finishScan(scan);
        report.finished.push(scanId);
      }
      const statements = [scanUpsert(db!, orgId, scan, new Date(now).toISOString())];
      if (results.length) statements.push(db!.prepare("DELETE FROM scan_tasks WHERE scan_id = ?1 AND i IN (SELECT value FROM json_each(?2))").bind(scanId, JSON.stringify(results.map((r) => r.i))));
      if (changes.length) statements.push(writeTasks(changes));
      spend(statements.length);
      await db!.batch(statements);
    }
  }

  /** A queued scan with no tasks left can't make progress (its rows were lost): close it as it stands. */
  async function closeStuck() {
    spend();
    const { results } = await db!
      .prepare("SELECT data, org_id FROM scans WHERE status = 'running' AND json_extract(data, '$.queued') = 1 AND org_id IS NOT NULL AND id NOT IN (SELECT scan_id FROM scan_tasks) LIMIT 3")
      .all<{ data: string; org_id: string }>();
    for (const row of results) {
      if (left() < 1) return;
      const scan = JSON.parse(row.data) as Scan;
      // Points that never got an answer are marked failed, so the scan reads "N points failed" with a Retry.
      const closed = finishScan(mergeResults(scan, failedResults(scanOrder(scan), "The scheduled run was interrupted")));
      spend();
      await scanUpsert(db!, row.org_id, closed, new Date(now).toISOString()).run();
      report.finished.push(scan.id);
    }
  }

  /** Run `fn` over `items`, CONCURRENCY at a time. A slot is an Error when its call threw, undefined when time ran out first. */
  async function pool(items: TaskRow[], fn: (t: TaskRow) => Promise<QueuedResult>) {
    const out: (QueuedResult | Error | undefined)[] = new Array(items.length);
    let next = 0;
    const worker = async () => {
      while (next < items.length && Date.now() < deadline) {
        const at = next++;
        out[at] = await fn(items[at]).catch((e) => (e instanceof Error ? e : new Error(String(e))));
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, worker));
    return out;
  }
}
