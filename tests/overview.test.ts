import assert from "node:assert/strict";
import { test } from "node:test";
import { directionOf, locations, movers, previousOf } from "../lib/geogrid/portfolio";
import type { Scan, ScanSource } from "../tools/geogrid/types";

const biz = (id: string) => ({ id, name: id, address: "", lat: 30, lng: -97 });

/** A lite 3×3 scan where the business ranks `rank` at every point. */
function scan(id: string, business: string, keyword: string, day: number, rank: number | null, extra: Partial<Scan> = {}): Scan {
  return {
    id,
    runId: id,
    createdAt: `2026-11-${String(day).padStart(2, "0")}T16:00:00Z`,
    business: biz(business),
    keyword,
    grid: { shape: "square", size: 3, spacing: 1, unit: "mi", center: { lat: 30, lng: -97 }, disabled: [] },
    depth: 20,
    zoom: 13,
    provider: "mock",
    places: [],
    points: Array.from({ length: 9 }, (_, i) => ({ i, lat: 30, lng: -97, ranked: [], rank })),
    targetIdx: 0,
    openAtScan: null,
    status: "complete",
    total: 9,
    cost: 0,
    schedule: "once",
    lite: true,
    ...extra,
  };
}

test("movers: drops come first, then gains, and steady keywords are left out", () => {
  const rows = movers([
    scan("a1", "A", "plumber", 1, 2),
    scan("a2", "A", "plumber", 8, 6), // top 3 share 100% → 0%
    scan("b1", "B", "roofer", 1, 9),
    scan("b2", "B", "roofer", 8, 1), // 0% → 100%
    scan("c1", "C", "dentist", 1, 5),
    scan("c2", "C", "dentist", 8, 5), // no change
    scan("d1", "D", "hvac", 8, 4), // one scan: nothing to compare
  ]);
  assert.deepEqual(rows.map((r) => [r.now.id, r.direction, r.top3Change]), [["a2", "dropping", -100], ["b2", "improving", 100]]);
  assert.equal(rows[0].before.id, "a1");
  assert.equal(rows[0].rankChange, -4, "a worse average rank is a negative change");
});

test("movers: a rank move with the same top 3 share still counts", () => {
  const [row] = movers([scan("a1", "A", "plumber", 1, 12), scan("a2", "A", "plumber", 8, 8)]);
  assert.equal(row.top3Change, 0);
  assert.equal(row.direction, "improving");
});

test("movers: Maps is compared with Maps, Local Pack with Local Pack, and running scans wait", () => {
  const pack = { source: "pack" as ScanSource };
  const rows = movers([
    scan("m1", "A", "plumber", 1, 2),
    scan("p1", "A", "plumber", 1, 9, pack),
    scan("m2", "A", "plumber", 8, 2),
    scan("p2", "A", "plumber", 8, 2, pack),
    scan("m3", "A", "plumber", 9, 15, { status: "running" }),
  ]);
  assert.deepEqual(rows.map((r) => [r.before.id, r.now.id]), [["p1", "p2"]]);
});

test("movers: capped, and a short side gives its rows to the other", () => {
  const scans = Array.from({ length: 8 }, (_, k) => [scan(`k${k}a`, "A", `kw ${k}`, 1, 2), scan(`k${k}b`, "A", `kw ${k}`, 8, 5 + k)]).flat();
  scans.push(scan("g1", "A", "gain", 1, 8), scan("g2", "A", "gain", 8, 1));
  const rows = movers(scans, 6);
  assert.equal(rows.length, 6);
  assert.deepEqual(rows.map((r) => r.direction), ["dropping", "dropping", "dropping", "dropping", "dropping", "improving"]);
  assert.equal(rows[0].now.id, "k7b", "the worst drop leads");
});

test("a business's change skips a previous scan from another source", () => {
  const history = [scan("m1", "A", "plumber", 1, 9), scan("p1", "A", "plumber", 2, 1, { source: "pack" }), scan("m2", "A", "plumber", 8, 2)];
  assert.equal(previousOf(history)?.id, "m1");
  const [loc] = locations(history);
  assert.equal(loc.before?.solv, 0);
  assert.equal(loc.nowComparable?.solv, 1);
  assert.deepEqual(loc.solvTrend, [0, 1, 1]);
  assert.equal(directionOf((loc.nowComparable!.solv - loc.before!.solv) * 100), "improving");
  assert.equal(directionOf(1), "steady");
  assert.equal(directionOf(null), null);
});
