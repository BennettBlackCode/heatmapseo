import assert from "node:assert/strict";
import { test } from "node:test";
import { buildRows, filterRows, latestRows, listQuery, pageButtons, pageOf, parseListState, sortRows, type ListState } from "../lib/geogrid/scan-list";
import type { Scan, ScanSchedule } from "../tools/geogrid/types";

/** A lite 3×3 scan where the business ranks `rank` at every point. */
function scan(id: string, business: string, keyword: string, day: number, rank: number | null, extra: Partial<Scan> = {}): Scan {
  return {
    id,
    runId: id,
    createdAt: `2026-11-${String(day).padStart(2, "0")}T16:00:00Z`,
    business: { id: business, name: business, address: "", lat: 30, lng: -97 },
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

// Newest first, as the store hands them over.
const SCANS = [
  scan("a3", "Apex", "plumber", 20, 2),
  scan("b1", "Blue", "roofer", 18, 9),
  scan("a2", "Apex", "plumber", 10, 5),
  scan("a1", "Apex", "plumber", 1, 4),
  scan("p1", "Apex", "plumber", 5, 3, { source: "pack" }),
  scan("c1", "Cedar", "dentist", 2, 1),
];
const sched = { id: "s", businessId: "Blue", keyword: "roofer", rule: { every: 2, unit: "week", start: "2026-11-01", time: "09:00" }, nextRunAt: "2026-12-01T09:00:00Z", active: true, lastScanId: null } as ScanSchedule;
const rows = buildRows(SCANS, (s) => (s.business.id === sched.businessId && s.keyword === sched.keyword ? sched : undefined));
const state = (over: Partial<ListState> = {}): ListState => ({ ...parseListState(new URLSearchParams()), ...over });

test("rows: history, change and latest per keyword", () => {
  const a3 = rows.find((r) => r.scan.id === "a3")!;
  assert.equal(a3.history.length, 3);
  assert.equal(a3.idx, 3);
  assert.equal(a3.change, 3);
  assert.equal(a3.kind, "improved");
  assert.equal(rows.find((r) => r.scan.id === "a2")!.kind, "dropped");
  assert.equal(rows.find((r) => r.scan.id === "a1")!.kind, "first");
  // The Local Pack scan is its own group.
  assert.equal(rows.find((r) => r.scan.id === "p1")!.kind, "first");
  assert.deepEqual(latestRows(rows).map((r) => r.scan.id), ["a3", "b1", "p1", "c1"]);
});

test("filters: search, client, change, date, repeat, source", () => {
  const now = Date.parse("2026-11-21T00:00:00Z");
  const ids = (over: Partial<ListState>) => filterRows(latestRows(rows), state(over), now).map((r) => r.scan.id);
  assert.deepEqual(ids({ q: "ROOF" }), ["b1"]);
  assert.deepEqual(ids({ clients: ["Apex"] }), ["a3", "p1"]);
  assert.deepEqual(ids({ f: { ...state().f, change: ["first"] } }), ["b1", "p1", "c1"]);
  assert.deepEqual(ids({ f: { ...state().f, date: ["7"] } }), ["a3", "b1"]);
  assert.deepEqual(ids({ f: { ...state().f, repeat: ["yes"] } }), ["b1"]);
  assert.deepEqual(ids({ f: { ...state().f, source: ["pack"] } }), ["p1"]);
});

test("sorts: missing values last, ties newest first", () => {
  const ids = (sort: ListState["sort"]) => sortRows(latestRows(rows), sort).map((r) => r.scan.id);
  assert.deepEqual(ids({ key: "avg", dir: "asc" }), ["c1", "a3", "p1", "b1"]);
  assert.deepEqual(ids({ key: "change", dir: "desc" }), ["a3", "b1", "p1", "c1"]);
  assert.deepEqual(ids({ key: "client", dir: "asc" }), ["a3", "p1", "b1", "c1"]);
});

test("paging", () => {
  assert.deepEqual(pageOf(0, 3, 50), { pages: 1, page: 1, from: 0, to: 0 });
  assert.deepEqual(pageOf(412, 2, 50), { pages: 9, page: 2, from: 50, to: 100 });
  assert.deepEqual(pageOf(412, 99, 50), { pages: 9, page: 9, from: 400, to: 412 });
  assert.deepEqual(pageOf(100, 4, 25), { pages: 4, page: 4, from: 75, to: 100 });
  assert.deepEqual(pageButtons(1, 1), [1]);
  assert.deepEqual(pageButtons(1, 9), [1, 2, 0, 9]);
  assert.deepEqual(pageButtons(5, 9), [1, 0, 4, 5, 6, 0, 9]);
  assert.deepEqual(pageButtons(3, 9), [1, 2, 3, 4, 0, 9]);
  assert.deepEqual(pageButtons(9, 9), [1, 0, 8, 9]);
});

test("URL state round trip, defaults left out", () => {
  assert.equal(listQuery(state()), "");
  const s = state({ q: "plumber", clients: ["a", "b"], view: "every", sort: { key: "avg", dir: "asc" }, page: 3, per: 25, f: { ...state().f, grid: ["7×7"], status: ["running"] } });
  assert.deepEqual(parseListState(new URLSearchParams(listQuery(s))), s);
  // Junk is dropped.
  const junk = parseListState(new URLSearchParams("view=x&sort=foo-up&per=7&page=-2&change=bad,improved&date=7,30"));
  assert.deepEqual([junk.view, junk.sort, junk.per, junk.page, junk.f.change, junk.f.date], ["latest", { key: "date", dir: "desc" }, 50, 1, ["improved"], ["7"]]);
});
