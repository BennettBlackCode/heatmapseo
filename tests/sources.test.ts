import assert from "node:assert/strict";
import { test } from "node:test";
import type { PostedPoint, QueuedPoint, RankQueue } from "../tools/geogrid/providers/dataforseo";
import { activePoints, estimateCost, estimateRun } from "../tools/geogrid/grid";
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

test("Local Pack is billed per 10 results, Maps per 100; device doesn't change the price", () => {
  assert.equal(estimateCost(10, 1, 20, "live", "maps").usd, 0.02);
  assert.equal(+estimateCost(10, 1, 20, "live", "pack").usd.toFixed(6), 0.04);
  assert.equal(+estimateCost(10, 1, 20, "queued", "pack").usd.toFixed(6), 0.012);
  assert.equal(+estimateRun(10, 2, 20, "queued", ["maps", "pack"]).usd.toFixed(6), 0.036);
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

test("a repeat saved with both sources now runs Google Maps only, and keeps the device", async () => {
  const db = memoryDb();
  await db
    .prepare("INSERT INTO schedules (id, org_id, business_key, keyword, business, grid, depth, zoom, rule, tz, next_run_at, created_at, updated_at, sources, device) VALUES ('both1', 'legacy', ?1, 'plumber', ?2, ?3, 20, 14, ?4, 'UTC', ?5, ?6, ?6, ?7, 'mobile')")
    .bind(BUSINESS.id, JSON.stringify(BUSINESS), JSON.stringify(GRID), JSON.stringify({ every: 1, unit: "week", start: "2026-11-01", time: "09:00" }), Math.floor(NOW / 1000) - 60, new Date(NOW).toISOString(), JSON.stringify(["maps", "pack"]))
    .run();

  const report = await runScheduler({ DB: db, HEATMAPSEO_PROVIDER: "mock" }, NOW);
  assert.equal(report.started.length, 1);
  const scan = await scanOf(db, report.started[0]);
  assert.equal(scan.source, "maps");
  assert.ok(scan.device === "mobile" && scan.status === "complete");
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
