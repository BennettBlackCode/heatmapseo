import assert from "node:assert/strict";
import { test } from "node:test";
import { activePoints } from "../tools/geogrid/grid";
import { mockRank } from "../tools/geogrid/providers/mock";
import { actionPlan, planText } from "../tools/geogrid/priority";
import { mergeResults, newScan } from "../tools/geogrid/scan";
import type { Place, Scan } from "../tools/geogrid/types";

const BUSINESS = { id: "you", name: "Radiant Plumbing", address: "Austin, TX", lat: 30.27, lng: -97.74, rating: 4.8, reviews: 300, category: "Plumber" };
const grid = (size: number) => ({ shape: "square" as const, size, spacing: 1, unit: "mi" as const, center: { lat: 30.27, lng: -97.74 }, disabled: [] });

const rival = (n: number, extra: Partial<Place> = {}): Place => ({ key: `r${n}`, name: `Rival ${n}`, rating: 4.6, reviews: 250, category: "Plumber", ...extra });

/**
 * A scan where `order(row, col)` gives the listing keys at each point, best first.
 * "you" is the scanned business; anything else is looked up in `rivals`.
 */
function build(size: number, rivals: Place[], order: (row: number, col: number) => string[], over: Partial<Scan> & { you?: Partial<Place> } = {}): Scan {
  const { you, ...rest } = over;
  const business = { ...BUSINESS, ...you };
  const base = newScan({ id: "s1", runId: "s1", business, keyword: "plumber", grid: grid(size), depth: 20, zoom: 14, provider: "mock", createdAt: rest.createdAt ?? "2026-11-20T15:00:00Z" });
  const byKey = new Map(rivals.map((p) => [p.key, p]));
  const results = activePoints(base.grid).map((p) => ({
    i: p.i,
    places: order(p.row, p.col).map((k) => (k === "you" ? { key: business.id, name: business.name, rating: business.rating, reviews: business.reviews, category: business.category, ...you } : byKey.get(k)!)),
  }));
  return { ...mergeResults(base, results), ...rest, status: "complete" };
}

const field = (n: number) => Array.from({ length: n }, (_, k) => rival(k + 1));
const keys = (n: number) => field(n).map((p) => p.key);

test("an unclaimed listing is the top priority", () => {
  const scan = build(5, field(5), () => ["you", ...keys(5)], { you: { claimed: false } });
  const plan = actionPlan(scan)!;
  assert.equal(plan.top.id, "claim");
  assert.equal(plan.top.impact, "high");
  assert.equal(plan.top.effort, "low");
});

test("a business that already wins is told to hold it", () => {
  const scan = build(5, field(5), () => ["you", ...keys(5)]);
  const plan = actionPlan(scan)!;
  assert.equal(plan.top.id, "hold");
  assert.match(plan.top.summary, /Top 3 at 100% of points, average rank 1\.0/);
  assert.ok(plan.others.length >= 2 && plan.others.length <= 3);
});

test("a weak compass direction is called out by name, with the numbers", () => {
  // #1 everywhere except due west of the centre (bearing within 22.5° of west), where "you" isn't found.
  const west = (row: number, col: number) => col < 3 && Math.abs(3 - row) <= (3 - col) * Math.tan(Math.PI / 8);
  const scan = build(7, field(5), (row, col) => (west(row, col) ? keys(5) : ["you", ...keys(5)]));
  const plan = actionPlan(scan)!;
  const sector = [plan.top, ...plan.others].find((a) => a.id === "sector");
  assert.ok(sector, "expected a sector action");
  assert.equal(sector.title, "Win the west side");
  assert.match(sector.summary, /You average \d+\.\d to the west/);
  // Rival 1 is #1 on the west side.
  assert.match(sector.why, /Rival 1 first/);
});

test("one rival holding the points you lose is named", () => {
  const scan = build(5, field(6), (row) => (row < 2 ? ["r1", "r2", "r3", "r4", "you"] : ["you", ...keys(5)]));
  const plan = actionPlan(scan)!;
  const r = [plan.top, ...plan.others].find((a) => a.id === "rival");
  assert.ok(r);
  assert.equal(r.title, "Take ground from Rival 1");
  assert.match(r.summary, /#1 at 10 of the 10 points/);
});

test("a review gap against the listings that outrank you", () => {
  const big = [rival(1, { reviews: 900 }), rival(2, { reviews: 1100 }), rival(3, { reviews: 1000 })];
  const scan = build(5, big, () => ["r1", "r2", "r3", "you"], { you: { reviews: 120 } });
  const plan = actionPlan(scan)!;
  const r = [plan.top, ...plan.others].find((a) => a.id === "reviews");
  assert.ok(r);
  assert.equal(r.impact, "high");
  assert.match(r.summary, /median of 1,000 reviews/);
  assert.match(r.start, /147 new reviews a month/);
});

test("a winning category that isn't yours", () => {
  const hvac = field(4).map((p) => ({ ...p, category: "HVAC contractor" }));
  const scan = build(5, hvac, () => ["r1", "r2", "r3", "you", "r4"]);
  const plan = actionPlan(scan)!;
  const c = [plan.top, ...plan.others].find((a) => a.id === "category");
  assert.ok(c);
  assert.match(c.summary, /“HVAC contractor”/);
  assert.match(c.summary, /Yours is “Plumber”/);
});

test("not found at most points", () => {
  const scan = build(5, field(25), (row, col) => (row === 2 && col === 2 ? ["you"] : keys(20)));
  const plan = actionPlan(scan)!;
  assert.equal(plan.top.id, "missing");
  assert.match(plan.top.summary, /Not in the top 20 at 24 of 25 points/);
});

test("a drop since the previous scan, with who came in", () => {
  const prev = build(5, field(5), () => ["you", ...keys(5)], { id: "s0", createdAt: "2026-11-10T15:00:00Z" });
  const now = build(5, [...field(5), rival(9, { name: "Newcomer Plumbing" })], (row) => (row < 3 ? ["r9", "r1", "r2", "you"] : ["you", ...keys(5)]));
  const plan = actionPlan(now, prev)!;
  assert.equal(plan.top.id, "drop");
  assert.match(plan.top.title, /^Find what changed since Nov 1[01]$/);
  assert.match(plan.top.start, /Newcomer Plumbing, new in the top 3 at 15 points/);
});

test("rank falling off with distance", () => {
  // 7×7: top 3 near the middle, gone at the edge.
  const scan = build(7, field(25), (row, col) => {
    const ring = Math.max(Math.abs(row - 3), Math.abs(col - 3));
    return ring <= 1 ? ["you", ...keys(19)] : ring === 2 ? [...keys(8), "you", ...keys(19).slice(8)] : keys(20);
  });
  const plan = actionPlan(scan)!;
  const r = [plan.top, ...plan.others].find((a) => a.id === "reach");
  assert.ok(r);
  assert.equal(r.title, "Push past 1 mi");
});

test("the same scan always gives the same plan, and empty scans give none", () => {
  const scan = mergeResults(
    newScan({ id: "m1", runId: "m1", business: BUSINESS, keyword: "plumber near me", grid: grid(9), depth: 20, zoom: 14, provider: "mock", createdAt: "2026-11-25T15:00:00Z" }),
    mockRank({ business: BUSINESS, keyword: "plumber near me", points: activePoints(grid(9)), depth: 20, at: "2026-11-25T15:00:00Z" }),
  );
  const a = actionPlan(scan)!;
  const b = actionPlan(structuredClone(scan))!;
  assert.deepEqual(a, b);
  assert.ok(a.others.length >= 2 && a.others.length <= 3);
  assert.ok(new Set([a.top.id, ...a.others.map((o) => o.id)]).size === a.others.length + 1, "no action twice");
  assert.match(planText(a), /^Top priority: /);
  assert.equal(actionPlan(newScan({ id: "e", runId: "e", business: BUSINESS, keyword: "x", grid: grid(3), depth: 20, zoom: 14, provider: "mock" })), null);
});
