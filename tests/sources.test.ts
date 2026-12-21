import assert from "node:assert/strict";
import { test } from "node:test";
import { createDataForSeoProvider, createDataForSeoQueue, type PostedPoint, type QueuedPoint, type RankQueue } from "../tools/geogrid/providers/dataforseo";
import { activePoints, computeMetrics, depthFor, estimateCost, estimateRun, serpsPerPoint } from "../tools/geogrid/grid";
import { mockRank } from "../tools/geogrid/providers/mock";
import { deviceOf, mergeResults, newScan, parseSources, sourceOf, toSummary, fromSummary } from "../tools/geogrid/scan";
import type { ScanSource, Scan } from "../tools/geogrid/types";
import { queuedScan, runScheduler } from "../lib/server/scheduler";
import { memoryDb } from "./d1.mjs";

const NOW = Date.UTC(2026, 11, 1, 15);
const BUSINESS = { id: "biz-1", name: "Radiant Plumbing", address: "Austin, TX", lat: 30.27, lng: -97.74 };
const GRID = { shape: "square" as const, size: 3, spacing: 1, unit: "mi" as const, center: { lat: 30.27, lng: -97.74 }, disabled: [] };

/** A stand-in for DataForSEO's queue that records which endpoint each call went to. */
function fakeQueue() {
  const posts: { source: ScanSource; points: QueuedPoint[] }[] = [];
  const readyAsked: ScanSource[] = [];
  const got: { id: string; source: ScanSource }[] = [];
  const queue: RankQueue = {
    async post(points, source = "maps") {
      posts.push({ source, points });
      return points.map((p, n): PostedPoint => ({ tag: p.tag, id: `${source}-${posts.length}-${n}`, cost: 0.0006 }));
    },
    async ready(source = "maps") {
      readyAsked.push(source);
      return posts.filter((p) => p.source === source).flatMap((p) => p.points.map((_, n) => ({ id: `${source}-${posts.indexOf(p) + 1}-${n}` })));
    },
    async get(id, _depth, source = "maps") {
      got.push({ id, source });
      return { state: "done", places: [{ key: BUSINESS.id, name: BUSINESS.name }] };
    },
  };
  return { queue, posts, readyAsked, got };
}

const scanOf = async (db: ReturnType<typeof memoryDb>, id: string) => JSON.parse((await db.prepare("SELECT data FROM scans WHERE id = ?1").bind(id).first<{ data: string }>())!.data) as Scan;

test("a 3-pack point reads the top 10, one billed page, so it costs the same as a Maps point", () => {
  // Local Finder bills per 10 results and Maps per 100. Old 3-pack scans read 20, two pages.
  assert.equal(serpsPerPoint(20, "pack"), 2);
  assert.equal(serpsPerPoint(100, "maps"), 1);
  assert.equal(depthFor("pack", 20), 10);
  assert.equal(depthFor("pack", 100), 10);
  assert.equal(depthFor("maps", 50), 50);
  assert.equal(estimateCost(10, 1, 20, "live", "maps").usd, 0.02);
  // A scan's own cost is at the depth it read: an old 3-pack scan at 20 cost two pages a point.
  assert.equal(+estimateCost(10, 1, 20, "live", "pack").usd.toFixed(6), 0.04);
  // A run asks for one depth, and its 3-pack scan reads 10 of it.
  assert.equal(+estimateRun(10, 1, 20, "live", ["pack"]).usd.toFixed(6), 0.02);
  assert.equal(+estimateRun(10, 1, 100, "queued", ["pack"]).usd.toFixed(6), 0.006);
  assert.equal(+estimateRun(10, 2, 20, "queued", ["maps", "pack"]).usd.toFixed(6), 0.024);
  assert.equal(estimateRun(10, 2, 20, "queued", ["maps", "pack"]).requests, 40);
});

test("old scans read as Google Maps on desktop, and the source survives the summary form", () => {
  const old = { source: undefined, device: undefined };
  assert.equal(sourceOf(old), "maps");
  assert.equal(deviceOf(old), "desktop");
  assert.deepEqual(parseSources(undefined), ["maps"]);
  assert.deepEqual(parseSources(["pack", "maps", "nope"]), ["maps", "pack"]);
  const scan = newScan({ id: "a", runId: "a", business: BUSINESS, keyword: "plumber", grid: GRID, depth: 20, zoom: 14, provider: "mock", source: "pack", device: "mobile" });
  const back = fromSummary(toSummary(scan));
  assert.equal(back.source, "pack");
  assert.equal(back.device, "mobile");
});

test("the demo gives Maps, Local Pack and mobile their own rankings", () => {
  const points = activePoints({ ...GRID, size: 9 });
  const run = (source: ScanSource, device: "desktop" | "mobile" = "desktop") => mockRank({ business: BUSINESS, keyword: "plumber", points, depth: 20, at: "2026-11-25T15:00:00Z", source, device }).map((r) => r.places.map((p) => p.key).join(","));
  assert.notDeepEqual(run("maps"), run("pack"));
  assert.notDeepEqual(run("maps"), run("maps", "mobile"));
  assert.deepEqual(run("pack"), run("pack"));
});

test("live and queued Maps searches use the pin location without restricting listings to the phone screen", async (t) => {
  const sent = new Map<string, Record<string, unknown>>();
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    const [task] = JSON.parse(String(init.body));
    sent.set(new URL(url).pathname, task);
    return Response.json({ status_code: 20000, tasks: [{ id: "test", status_code: url.endsWith("/task_post") ? 20100 : 20000 }] });
  });
  const live = createDataForSeoProvider("test", "test");
  const queue = createDataForSeoQueue("test", "test");
  const point = { i: 0, lat: 30.27, lng: -97.74 };
  for (const source of ["maps", "pack"] as const) {
    const opts = { keyword: "plumber", depth: depthFor(source, 20), zoom: 14, device: "mobile" as const };
    await live.rank({ business: BUSINESS, points: [point], ...opts, source });
    await queue.post([{ ...point, ...opts, tag: "pin0" }], source);
  }
  for (const action of ["live/advanced", "task_post"]) {
    const maps = sent.get(`/v3/serp/google/maps/${action}`)!;
    const pack = sent.get(`/v3/serp/google/local_finder/${action}`)!;
    assert.equal(maps.location_coordinate, "30.27,-97.74,14z");
    assert.equal(maps.device, "mobile");
    assert.equal(maps.search_this_area, false, action);
    assert.ok(!("search_this_area" in pack), action);
  }
});

test("a Local Pack scan is posted to and collected from the Local Finder endpoint", async () => {
  const db = memoryDb();
  const { queue, posts, readyAsked, got } = fakeQueue();
  const maps = queuedScan(db, "legacy", { id: "mapsscan01", runId: "run1", business: BUSINESS, keyword: "plumber", grid: GRID, depth: 20, zoom: 14, source: "maps", mock: false, now: NOW });
  const pack = queuedScan(db, "legacy", { id: "packscan01", runId: "run1", business: BUSINESS, keyword: "plumber", grid: GRID, depth: 20, zoom: 14, source: "pack", device: "mobile", mock: false, now: NOW });
  await db.batch([...maps.statements, ...pack.statements]);

  await runScheduler({ DB: db }, NOW, queue);
  assert.deepEqual(posts.map((p) => p.source).sort(), ["maps", "pack"]);
  const packPost = posts.find((p) => p.source === "pack")!;
  assert.equal(packPost.points.length, 9);
  assert.ok(packPost.points.every((p) => p.device === "mobile" && p.tag.startsWith("heatmapseo:packscan01:")));
  assert.ok(posts.find((p) => p.source === "maps")!.points.every((p) => p.device === "desktop"));

  // A minute later both sources are asked for what's ready, and each task is fetched from its own endpoint.
  const report = await runScheduler({ DB: db }, NOW + 60_000, queue);
  assert.deepEqual([...readyAsked].sort(), ["maps", "pack"]);
  assert.ok(got.filter((g) => g.id.startsWith("pack-")).every((g) => g.source === "pack"));
  assert.ok(got.filter((g) => g.id.startsWith("maps-")).every((g) => g.source === "maps"));
  assert.deepEqual(report.finished.sort(), ["mapsscan01", "packscan01"]);
  const done = await scanOf(db, "packscan01");
  assert.equal(done.status, "complete");
  assert.equal(done.source, "pack");
  assert.equal(done.device, "mobile");
});

test("a repeat saved with both sources makes one scan of each per run, the 3-pack reading the top 10", async () => {
  const db = memoryDb();
  await db
    .prepare("INSERT INTO schedules (id, org_id, business_key, keyword, business, grid, depth, zoom, rule, tz, next_run_at, created_at, updated_at, sources, device) VALUES ('both1', 'legacy', ?1, 'plumber', ?2, ?3, 20, 14, ?4, 'UTC', ?5, ?6, ?6, ?7, 'mobile')")
    .bind(BUSINESS.id, JSON.stringify(BUSINESS), JSON.stringify(GRID), JSON.stringify({ every: 1, unit: "week", start: "2026-11-01", time: "09:00" }), Math.floor(NOW / 1000) - 60, new Date(NOW).toISOString(), JSON.stringify(["maps", "pack"]))
    .run();

  const report = await runScheduler({ DB: db, HEATMAPSEO_PROVIDER: "mock" }, NOW);
  assert.equal(report.started.length, 2, "one scan per source");
  const { results } = await db.prepare("SELECT data FROM scans").all<{ data: string }>();
  const scans = results.map((r) => JSON.parse(r.data) as Scan);
  assert.deepEqual(scans.map((s) => s.source).sort(), ["maps", "pack"]);
  assert.equal(scans[0].runId, scans[1].runId);
  assert.deepEqual(Object.fromEntries(scans.map((s) => [s.source, s.depth])), { maps: 20, pack: 10 });
  assert.ok(scans.every((s) => s.device === "mobile" && s.status === "complete"));
});

test("schedules saved before migration 0007 still run, as Google Maps on mobile", async () => {
  const db = memoryDb();
  await db
    .prepare("INSERT INTO schedules (id, org_id, business_key, keyword, business, grid, depth, zoom, rule, tz, next_run_at, created_at, updated_at) VALUES ('old1', 'legacy', ?1, 'plumber', ?2, ?3, 20, 14, ?4, 'UTC', ?5, ?6, ?6)")
    .bind(BUSINESS.id, JSON.stringify(BUSINESS), JSON.stringify(GRID), JSON.stringify({ every: 1, unit: "week", start: "2026-11-01", time: "09:00" }), Math.floor(NOW / 1000) - 60, new Date(NOW).toISOString())
    .run();
  const report = await runScheduler({ DB: db, HEATMAPSEO_PROVIDER: "mock" }, NOW);
  assert.equal(report.started.length, 1);
  const scan = await scanOf(db, report.started[0]);
  assert.equal(scan.source, "maps");
  assert.equal(scan.device, "mobile");
});

test("a scan's estimated cost follows its source", () => {
  const base = { ...newScan({ id: "c", runId: "c", business: BUSINESS, keyword: "plumber", grid: GRID, depth: 20, zoom: 14, provider: "dataforseo", source: "pack" }) };
  const merged = mergeResults(base, mockRank({ business: BUSINESS, keyword: "plumber", points: activePoints(GRID), depth: 20 }).map(({ i, places }) => ({ i, places })));
  assert.equal(+merged.cost.toFixed(6), 0.036);
});

test("a 3-pack scan's numbers have no 11–20 row, since it reads only the top 10", () => {
  assert.deepEqual(computeMetrics([1, 5, null], 10).buckets.map((b) => b.label), ["1–3", "4–10", "Not found"]);
  assert.deepEqual(computeMetrics([1, 15, null], 20).buckets.map((b) => b.label), ["1–3", "4–10", "11–20", "Not found"]);
});
