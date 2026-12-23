import "./hosted.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { scanSetup } from "../lib/geogrid/setup-defaults";
import { activePoints, estimateCost } from "../tools/geogrid/grid";
import { mergeResults } from "../tools/geogrid/scan";
import type { Scan } from "../tools/geogrid/types";
import { memoryDb } from "./d1.mjs";
import { routes, signIn } from "./geogrid-routes.mjs";
import { loadOrg, unitsMonth } from "../lib/server/tenant";
import { putSetting } from "../lib/server/settings";
import { readBudget } from "../lib/server/spend";
import { runScheduler } from "../lib/server/scheduler";

const business = { id: "biz", name: "Plumber", address: "", lat: 30, lng: -97 };
const grid = { shape: "square", size: 9, spacing: 1, unit: "mi", disabled: [], center: { lat: 30, lng: -97 } } as const;
const setup = { business, grid, keywords: ["plumber"], depth: 20, mode: "live", included: true };
const platform = { login: "platform", password: "test" };
const own = { login: "own", password: "test" };
const request = (body: unknown) => new Request("https://example.org/", { method: "POST", body: JSON.stringify(body) });
const search = (s: Scan) => ({ scanId: s.id, business, keyword: s.keyword, points: activePoints(s.grid).slice(0, 2), depth: s.depth, zoom: s.zoom, source: s.source });

async function session(plan: "free" | "pro" | "lifetime" | "selfhost", withOwn = false) {
  const db = memoryDb();
  await db.prepare("UPDATE organization SET plan = ?1 WHERE id = 'legacy'").bind(plan === "selfhost" ? "free" : plan).run();
  const ws = { db, plan, id: "legacy", keys: { demo: false, platform, own: withOwn ? own : undefined }, creds: withOwn ? { source: "own", dataforseo: own } : { source: "platform", dataforseo: platform } };
  signIn(ws);
  const [scans, item, rank, schedules] = await routes;
  const start = (patch = {}) => scans.POST(request({ ...setup, ...patch }));
  const save = (scan: Scan) => item.PUT(request(scan), { params: Promise.resolve({ id: scan.id }) });
  return { db, ws, start, save, rank: (body: unknown) => rank.POST(request(body)), schedules };
}

test("hosted setup defaults to Instant when the whole run fits the plan", () => {
  const free = { plan: "free", scansLeft: 3, month: null, platformMaxGrid: 9, ownKey: false } as const;
  const pro = { ...free, plan: "pro", scansLeft: null, month: { used: 98, included: 100, resets: "Jan 1" }, ownKey: true } as const;
  assert.equal(scanSetup(free, 9, 3).defaultSpeed, "live");
  assert.equal(scanSetup(free, 9, 4).over, true);
  assert.equal(scanSetup(pro, 9, 2).defaultSpeed, "live");
  assert.equal(scanSetup(pro, 9, 3).defaultSpeed, "queued");
  assert.equal(scanSetup(pro, 11, 1).included, false);
  assert.equal(scanSetup(null, 9, 1).defaultSpeed, "queued");
  assert.equal(estimateCost(81, 100, 20, "live").usd, 16.2);
});

test("three free scans, counted once per keyword and source, with no partial reservation", async () => {
  const { db, start } = await session("free");
  assert.equal((await start({ schedule: "weekly" })).status, 403);
  assert.equal((await start({ grid: { ...grid, size: 11 } })).status, 403);
  assert.equal((await start({ sources: ["maps", "pack"] })).status, 200);
  assert.equal((await start({ keywords: ["repair", "pipes"] })).status, 403);
  assert.equal((await loadOrg(db, "legacy"))!.scansUsed, 2);
  assert.equal((await start()).status, 200);
  assert.equal((await start()).status, 403);
  assert.equal((await db.prepare("SELECT count(*) n FROM scan_tasks").first())?.n, 0);
});

test("Instant charges the included key, protects paid points and lets failures retry without another scan", async (t) => {
  const { db, ws, start, rank, save } = await session("pro", true);
  const { scans: [s] } = await (await start()).json() as { scans: Scan[] };
  assert.equal(s.key, "platform");
  const batch = search(s);
  let attempts = 0;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.match(url, /maps\/live\/advanced$/);
    assert.equal(new Headers(init.headers).get("Authorization"), "Basic " + btoa("platform:test"));
    if (++attempts === 1) return new Response(null, { status: 503 });
    return Response.json({ status_code: 20000, tasks: [{ status_code: 20000, cost: 0.002, result: [{ items: [] }] }] });
  });
  for (const patch of [{ scanId: undefined }, { scanId: "missing" }, { keyword: "other" }, { source: "pack" }, { points: [batch.points[0], batch.points[0]] }, { points: [{ ...batch.points[0], lat: 42 }] }]) {
    assert.ok((await rank({ ...batch, ...patch })).status >= 400);
  }
  assert.equal(attempts, 0);
  const { results } = await (await rank(batch)).json();
  assert.ok(results[0].error);
  assert.equal(results[1].cost, 0.002);
  assert.equal((await rank(batch)).status, 409, "no double spend while the browser is saving");
  const progress = mergeResults(s, results);
  assert.equal((await save({ ...progress, keyword: "other", key: "own" })).status, 200);
  assert.equal((await save(s)).status, 409, "cannot erase a paid result");
  assert.equal((await rank({ ...batch, points: [batch.points[1]] })).status, 400);
  assert.equal((await rank({ ...batch, points: [batch.points[0]] })).status, 200);
  assert.equal((await loadOrg(db, ws.id))!.monthUsed, 1);
  assert.equal((await readBudget(db, ws)).spentUsd, 0, "no cost to the connected account");
  assert.equal((await db.prepare("SELECT usd FROM spend WHERE tool = 'geogrid:ours'").first())?.usd, 0.004);
});

test("a live first scan counts once, then its repeat uses the Standard queue and the last included scan", async () => {
  const { db, start, schedules } = await session("pro");
  await db.prepare("UPDATE organization SET units_month = ?1, units_used = 98").bind(unitsMonth()).run();
  const rule = { every: 1, unit: "week", start: "2026-11-01", time: "09:00", tz: "UTC" };
  const { scans: [s] } = await (await start({ schedule: rule })).json() as { scans: Scan[] };
  assert.equal(s.queued, undefined);
  assert.equal((await schedules.POST(request({ business, keyword: s.keyword, grid, rule, scanId: s.id, depth: s.depth, zoom: s.zoom }))).status, 200);
  assert.equal((await loadOrg(db, "legacy"))!.monthUsed, 99);
  db.raw.exec("UPDATE schedules SET next_run_at = 1");
  const report = await runScheduler({ DB: db, DATAFORSEO_LOGIN: platform.login, DATAFORSEO_PASSWORD: platform.password }, Date.now(), {
    post: async (points) => points.map((p) => ({ tag: p.tag, id: p.tag, cost: 0.0006 })),
    ready: async () => [],
    get: async () => ({ state: "pending" }),
  });
  assert.deepEqual(report.errors, []);
  assert.equal(report.posted, 81);
  assert.equal((await loadOrg(db, "legacy"))!.monthUsed, 100);
  assert.equal((await start()).status, 403);
});

test("overage is unlimited on the connected key, with no surprise switch or charge on a stale quote", async () => {
  const { db, start } = await session("lifetime", true);
  await db.prepare("UPDATE organization SET units_month = ?1, units_used = 100").bind(unitsMonth()).run();
  assert.equal((await start()).status, 409);
  const { scans: [s] } = await (await start({ included: false })).json();
  assert.equal(s.key, "own");
  assert.equal((await loadOrg(db, "legacy"))!.monthUsed, 100);
});

test("a live run refused by the spend cap or a storage failure gives its allowance back", async () => {
  const { db, start } = await session("free");
  await putSetting(db, "legacy", "spend_cap_usd", "0.10").run();
  assert.equal((await start()).status, 402, "a full live scan costs $0.162");
  assert.equal((await loadOrg(db, "legacy"))!.scansUsed, 0);
  await putSetting(db, "legacy", "spend_cap_usd", "1").run();
  db.raw.exec("CREATE TRIGGER reject_scan BEFORE INSERT ON scans BEGIN SELECT RAISE(ABORT, 'write failed'); END");
  await assert.rejects(start(), /write failed/);
  assert.equal((await loadOrg(db, "legacy"))!.scansUsed, 0);
});

test("the browser runs an entire 9×9 grid live and saves one repeat rule for the two sources", async (t) => {
  const { db, start, rank, save, schedules } = await session("pro");
  const { startRun } = await import("../lib/geogrid/runner");
  const { scanStore } = await import("../lib/geogrid/store");
  const { invalidateConfig } = await import("../lib/geogrid/config");
  invalidateConfig();
  const saved = new Set<string>();
  let finish!: () => void;
  const finished = new Promise<void>((resolve) => { finish = resolve; });
  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", async (path: string, init?: RequestInit) => {
    if (path === "/api/geogrid/config") return Response.json({ storage: "d1", provider: "dataforseo", queue: true, repeat: true });
    if (path === "/api/geogrid/scans" && !init) return Response.json({ scans: [] });
    const body = JSON.parse(String(init?.body));
    if (path === "/api/geogrid/scans") return start(body);
    if (path === "/api/geogrid/schedules") return schedules.POST(request(body));
    if (path === "/api/geogrid/rank") return rank(body);
    if (path.startsWith("/api/geogrid/scans/") && init?.method === "PUT") {
      const response = await save(body);
      if (response.ok && body.status === "complete") saved.add(body.id);
      if (saved.size === 2) finish();
      return response;
    }
    if (!path.endsWith("/live/advanced")) throw new Error("Unexpected request");
    calls.push(path);
    return Response.json({ status_code: 20000, tasks: [{ status_code: 20000, cost: 0.002, result: [{ items: [] }] }] });
  });
  await scanStore.ready();
  const scans = await startRun({
    ...setup, grid: { ...grid, disabled: [] }, provider: "dataforseo", sources: ["maps", "pack"], mode: "live",
    schedule: { every: 1, unit: "week", start: "2026-11-01", time: "09:00" },
  });
  await finished;
  assert.equal(calls.length, 162);
  assert.equal((await loadOrg(db, "legacy"))!.monthUsed, 2);
  assert.equal((await db.prepare("SELECT count(*) n FROM schedules").first())?.n, 1);
  assert.equal((await db.prepare("SELECT count(*) n FROM scan_tasks").first())?.n, 0);
  for (const scan of scans) {
    const stored = scanStore.get(scan.id)!;
    assert.equal(stored.key, "platform");
    assert.equal(stored.cost, 0.162);
    assert.equal(stored.points.length, 81);
    assert.ok(stored.points.every((p) => !p.error));
  }
});

test("a lost response can be recovered without creating an unlimited replay of the same paid point", async (t) => {
  const { start, rank } = await session("free");
  const { scans: [s] } = await (await start()).json();
  const batch = search(s);
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  t.mock.method(globalThis, "fetch", async () => Response.json({ status_code: 20000, tasks: [{ status_code: 20000, cost: 0.002 }] }));
  const pair = await Promise.all([rank(batch), rank(batch)]);
  assert.deepEqual(pair.map((r) => r.status).sort(), [200, 409]);
  now += 121_000;
  assert.equal((await rank(batch)).status, 200);
  now += 121_000;
  assert.equal((await rank(batch)).status, 409);
});

test("self-host setup defaults to Instant on either configured account with no scan allowance", async () => {
  for (const withOwn of [false, true]) {
    const { db, start } = await session("selfhost", withOwn);
    const choice = scanSetup({ plan: "selfhost", scansLeft: null, month: null, platformMaxGrid: 21, ownKey: withOwn }, 21, 6);
    assert.deepEqual(choice, { left: null, included: false, over: false, defaultSpeed: "live" });
    const { scans: [s] } = await (await start({ grid: { ...grid, size: 21 }, mode: choice.defaultSpeed, included: choice.included })).json();
    assert.equal(s.key, withOwn ? "own" : "platform");
    assert.equal(s.queued, undefined);
    assert.equal(s.total, 441);
    const org = await loadOrg(db, "legacy");
    assert.equal(org!.scansUsed + org!.monthUsed, 0);
  }
});
