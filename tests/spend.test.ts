import assert from "node:assert/strict";
import { test } from "node:test";
import type { PostedPoint, QueuedPoint, RankQueue } from "../tools/geogrid/providers/dataforseo";
import type { Scan } from "../tools/geogrid/types";
import { queuedScan, runScheduler } from "../lib/server/scheduler";
import { sealStatement, putSetting } from "../lib/server/settings";
import { assertBudget, capMessage, charge, monthStart, readBudget, SpendCapError, spendSummary } from "../lib/server/spend";
import { memoryDb } from "./d1.mjs";

/** The workspace migration 0011 makes for pre-accounts data: Lifetime, so it has repeating scans and its own keys. */
const ORG = "legacy";
const P = { id: ORG, plan: "lifetime" as const, creds: { source: "own" } };
const NOW = Date.UTC(2026, 10, 15, 12);
const LAST_MONTH = Date.UTC(2026, 9, 28);
const BUSINESS = { id: "biz-1", name: "Radiant Plumbing", address: "Austin, TX", lat: 30.27, lng: -97.74 };
const GRID = { shape: "square" as const, size: 3, spacing: 1, unit: "mi" as const, center: { lat: 30.27, lng: -97.74 }, disabled: [] };

/** A stand-in for DataForSEO's queue that bills $0.0006 a point and counts what it was sent. */
function fakeQueue() {
  const posted: QueuedPoint[] = [];
  const queue: RankQueue = {
    async post(points) {
      posted.push(...points);
      return points.map((p, n): PostedPoint => ({ tag: p.tag, id: `task-${posted.length}-${n}`, cost: 0.0006 }));
    },
    async ready() {
      return [];
    },
    async get() {
      return { state: "pending" };
    },
  };
  return { queue, posted };
}

async function addSchedule(db: ReturnType<typeof memoryDb>, id: string, keyword: string) {
  await db
    .prepare("INSERT INTO schedules (id, org_id, business_key, keyword, business, grid, depth, zoom, rule, tz, next_run_at, created_at, updated_at) VALUES (?1, 'legacy', ?2, ?3, ?4, ?5, 20, 14, ?6, 'UTC', ?7, ?8, ?8)")
    .bind(id, BUSINESS.id, keyword, JSON.stringify(BUSINESS), JSON.stringify(GRID), JSON.stringify({ every: 1, unit: "week", start: "2026-11-01", time: "09:00" }), Math.floor(NOW / 1000) - 60, new Date(NOW).toISOString())
    .run();
}

const scanOf = async (db: ReturnType<typeof memoryDb>, id: string) => JSON.parse((await db.prepare("SELECT data FROM scans WHERE id = ?1").bind(id).first<{ data: string }>())!.data) as Scan;

test("the ledger adds up per run and counts only this month", async () => {
  const db = memoryDb();
  await charge(db, ORG, "geogrid", "scan-a", 0.01, NOW);
  await charge(db, ORG, "geogrid", "scan-a", 0.008, NOW);
  await charge(db, ORG, "gbp-audit", "audit-a", 0.09, NOW);
  await charge(db, ORG, "geogrid", "scan-old", 5, LAST_MONTH);
  await charge(db, ORG, "geogrid", "scan-free", 0, NOW);

  const summary = await spendSummary(db, ORG, NOW);
  assert.equal(+summary.monthUsd.toFixed(4), 0.108);
  assert.deepEqual(summary.tools.map((t) => [t.tool, +t.usd.toFixed(4), t.runs]), [["gbp-audit", 0.09, 1], ["geogrid", 0.018, 1]]);
  assert.equal(monthStart(NOW), Date.UTC(2026, 10, 1) / 1000);
});

test("no cap: nothing is refused", async () => {
  const db = memoryDb();
  await charge(db, ORG, "geogrid", "scan-a", 400, NOW);
  assert.equal(capMessage(await readBudget(db, P, NOW), 100), null);
  await assertBudget(db, P, 100, NOW);
});

test("a run that would pass the cap is refused, with the numbers in the message", async () => {
  const db = memoryDb();
  await putSetting(db, ORG, "spend_cap_usd", "1").run();
  await charge(db, ORG, "geogrid", "scan-a", 0.9, NOW);

  await assertBudget(db, P, 0.1, NOW); // exactly reaches the cap: allowed
  await assert.rejects(assertBudget(db, P, 0.11, NOW), (e: unknown) => {
    assert.ok(e instanceof SpendCapError);
    assert.equal(e.status, 402);
    assert.match(e.message, /Monthly spend cap reached: \$0\.90 of \$1\.00 .* needs up to \$0\.11/);
    return true;
  });
  // Last month's spending doesn't count against this month.
  assert.equal(capMessage(await readBudget(db, P, Date.UTC(2026, 11, 1)), 0.5), null);
});

test("queued points that aren't billed yet count toward the cap", async () => {
  const db = memoryDb();
  await putSetting(db, ORG, "spend_cap_usd", "0.008").run();
  const { statements } = queuedScan(db, ORG, { id: "scan-q", business: BUSINESS, keyword: "plumber", grid: GRID, depth: 20, zoom: 14, mock: false, now: NOW });
  await db.batch(statements);
  const budget = await readBudget(db, P, NOW);
  assert.equal(+budget.pendingUsd.toFixed(4), 0.0054, "9 points waiting at $0.0006");
  assert.ok(capMessage(budget, 0.0054), "a second 9-point scan would pass the $0.008 cap");
});

test("without migration 0005 nothing is capped or recorded, and nothing breaks", async () => {
  const db = memoryDb();
  db.raw.exec("DROP TABLE spend; DROP TABLE settings;");
  assert.deepEqual(await readBudget(db, P, NOW), { capUsd: null, spentUsd: 0, pendingUsd: 0, ledger: false });
  await charge(db, ORG, "geogrid", "scan-a", 1, NOW);
  await assertBudget(db, P, 1000, NOW);
});

test("scheduler: a due run under the cap is posted and every post lands in the ledger", async () => {
  const db = memoryDb();
  await putSetting(db, ORG, "spend_cap_usd", "1").run();
  await addSchedule(db, "sched-1", "plumber");
  const { queue, posted } = fakeQueue();

  const report = await runScheduler({ DB: db }, NOW, queue);
  assert.equal(report.started.length, 1);
  assert.equal(report.posted, 9);
  assert.equal(posted.length, 9);
  const summary = await spendSummary(db, ORG, NOW);
  assert.deepEqual(summary.tools.map((t) => [t.tool, +t.usd.toFixed(4), t.runs]), [["geogrid", 0.0054, 1]]);
  const row = await db.prepare("SELECT ref FROM spend").first<{ ref: string }>();
  assert.equal(row!.ref, report.started[0], "charged to the scan it made");
});

test("scheduler: a due run over the cap spends nothing and is recorded as failed, with the reason", async () => {
  const db = memoryDb();
  await putSetting(db, ORG, "spend_cap_usd", "0.005").run(); // a 9-point run needs $0.0054
  await addSchedule(db, "sched-1", "plumber");
  const { queue, posted } = fakeQueue();

  const report = await runScheduler({ DB: db }, NOW, queue);
  assert.equal(posted.length, 0, "nothing was sent to the provider");
  assert.equal(report.posted, 0);
  assert.match(report.errors.join(" "), /Monthly spend cap reached/);

  const scan = await scanOf(db, report.started[0]);
  assert.equal(scan.status, "complete");
  assert.equal(scan.points.length, 9);
  assert.ok(scan.points.every((p) => /Monthly spend cap reached/.test(p.error ?? "")));
  assert.equal((await spendSummary(db, ORG, NOW)).monthUsd, 0);
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM scan_tasks").first<{ n: number }>())!.n, 0);
  // The schedule moved on: it is not retried every tick.
  assert.ok((await db.prepare("SELECT next_run_at FROM schedules").first<{ next_run_at: number }>())!.next_run_at > NOW / 1000);
});

test("scheduler: two runs due together can't slip past the cap as a pair", async () => {
  const db = memoryDb();
  await putSetting(db, ORG, "spend_cap_usd", "0.008").run(); // room for one 9-point run, not two
  await addSchedule(db, "sched-1", "plumber");
  await addSchedule(db, "sched-2", "emergency plumber");
  const { queue, posted } = fakeQueue();

  const report = await runScheduler({ DB: db }, NOW, queue);
  assert.equal(report.started.length, 2);
  assert.equal(posted.length, 9, "only one of the two was sent");
  const scans = await Promise.all(report.started.map((id) => scanOf(db, id)));
  assert.deepEqual(scans.map((s) => s.status).sort(), ["complete", "running"]);
});

test("scheduler: keys saved in Settings are used when the environment has none", async () => {
  const secret = "s3cr3ts3cr3ts3cr3ts3cr3ts3cr3ts3cr3ts3cr3t";
  const db = memoryDb();
  await db.batch([await sealStatement(db, ORG, secret, "dataforseo_login", "me@example.com"), await sealStatement(db, ORG, secret, "dataforseo_password", "pw")]);
  await addSchedule(db, "sched-1", "plumber");

  // No keys anywhere it can read: the run falls back to demo data, which is complete at once and free.
  const demo = await runScheduler({ DB: db }, NOW);
  assert.equal((await scanOf(db, demo.started[0])).provider, "mock");

  // With the secret, the saved keys are found: the scan is a real one, waiting to be posted.
  await db.prepare("UPDATE schedules SET next_run_at = ?1").bind(Math.floor(NOW / 1000) - 60).run();
  const realFetch = globalThis.fetch;
  let auth = "";
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    auth = String((init?.headers as Record<string, string>)?.Authorization ?? "");
    return new Response(JSON.stringify({ status_code: 20000, tasks: [] }), { status: 200 });
  }) as typeof fetch;
  try {
    const real = await runScheduler({ DB: db, HEATMAPSEO_SECRET: secret }, NOW);
    assert.equal((await scanOf(db, real.started[0])).provider, "dataforseo");
    assert.equal(auth, `Basic ${btoa("me@example.com:pw")}`, "the saved login and password were sent to DataForSEO");
  } finally {
    globalThis.fetch = realFetch;
  }
});
