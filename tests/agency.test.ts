import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanBranding, BrandingInputError, isEmptyBranding, onColor } from "../lib/branding/types";
import { readBranding, saveBranding } from "../lib/server/branding";
import { createProspect, getProspect, prospectBundle, prospectByToken, ProspectInputError, shareProspect, unshareProspect } from "../lib/server/prospects";
import { scanUpsert } from "../lib/server/d1";
import { bandOf, healthRow, sortRows } from "../lib/clients/health";
import { buildProspectReport, verdictOf } from "../tools/prospects/report";
import { memoryDb } from "./d1.mjs";

const ORG = "org-test";

const plumber = { id: "ChIJplumber", name: "Austin Plumbing Co", address: "2110 S Lamar Blvd, Austin, TX 78704", lat: 30.2489, lng: -97.7705, rating: 4.2, reviews: 40, category: "Plumber" };

/** A 3×3 scan where `ranks[i]` is the business's rank at point i (null = not found), with a strong rival always #1. */
function scan(id: string, keyword: string, ranks: (number | null)[], createdAt = "2026-11-20T10:00:00.000Z") {
  const places = [
    { key: "you", name: plumber.name, rating: 4.2, reviews: 40 },
    { key: "rival", name: "Rival Rooter", placeId: "ChIJrival", rating: 4.8, reviews: 400 },
    { key: "other", name: "Other Pipes", placeId: "ChIJother", rating: 4.6, reviews: 150 },
    ...Array.from({ length: 20 }, (_, n) => ({ key: `f${n}`, name: `Filler ${n}`, placeId: `ChIJf${n}` })),
  ];
  const others = places.map((_, idx) => idx).filter((idx) => idx !== 0);
  const points = ranks.map((r, i) => {
    const ranked = [...others];
    if (r !== null) ranked.splice(r - 1, 0, 0);
    return { i, lat: 0, lng: 0, ranked: ranked.slice(0, 20) };
  });
  return {
    id,
    runId: id,
    createdAt,
    business: plumber,
    keyword,
    grid: { shape: "square" as const, size: 3, spacing: 1, unit: "mi" as const, center: { lat: plumber.lat, lng: plumber.lng }, disabled: [] },
    depth: 20,
    zoom: 13,
    provider: "dataforseo" as const,
    places,
    points,
    targetIdx: 0,
    openAtScan: null,
    status: "complete" as const,
    total: 9,
    cost: 0.0054,
    schedule: "once" as const,
  };
}

test("branding is cleaned, and a bad save is refused", () => {
  const b = cleanBranding({ name: "  Northside   Marketing ", color: "#1A73E8", footerUrl: "northside.agency", hideBranding: true, extra: 1 });
  assert.equal(b.name, "Northside Marketing");
  assert.equal(b.color, "#1a73e8");
  assert.equal(b.footerUrl, "https://northside.agency/");
  assert.equal(b.hideBranding, true);
  assert.equal(cleanBranding({ color: "red" }).color, null, "loose reads drop a bad colour");
  assert.throws(() => cleanBranding({ color: "red" }, true), BrandingInputError);
  assert.throws(() => cleanBranding({ logo: "data:text/html;base64,PHNjcmlwdD4=" }, true), BrandingInputError);
  assert.throws(() => cleanBranding({ footerUrl: "javascript:alert(1)" }, true), BrandingInputError);
  assert.ok(isEmptyBranding(cleanBranding({})));
  assert.equal(onColor("#ffffff"), "#141414");
  assert.equal(onColor("#141414"), "#ffffff");
});

test("branding round-trips through the settings table", async () => {
  const db = memoryDb();
  assert.ok(isEmptyBranding(await readBranding(db, ORG)));
  await saveBranding(db, ORG, { name: "Northside", logo: "data:image/png;base64,iVBORw0KGgo=", color: "#112233" });
  const back = await readBranding(db, ORG);
  assert.equal(back.name, "Northside");
  assert.equal(back.logo, "data:image/png;base64,iVBORw0KGgo=");
  assert.ok(isEmptyBranding(await readBranding(db, "someone-else")), "another workspace has its own branding");
  assert.ok(isEmptyBranding(await readBranding(null, ORG)));
});

test("a prospect points at real scans, and its share link exposes no ids or cost", async () => {
  const db = memoryDb();
  const s = scan("scan1", "plumber", [1, 2, 4, 6, null, null, 3, 8, 12]);
  await scanUpsert(db, ORG, s).run();
  await assert.rejects(createProspect(db, ORG, { business: plumber, keywords: ["plumber"], scanIds: ["nope"] }), ProspectInputError);
  await assert.rejects(createProspect(db, ORG, { business: plumber, keywords: ["a", "b", "c", "d"], scanIds: ["scan1"] }), ProspectInputError);
  await assert.rejects(createProspect(db, "someone-else", { business: plumber, keywords: ["plumber"], scanIds: ["scan1"] }), ProspectInputError, "another workspace's scan can't be used");

  const p = await createProspect(db, ORG, { business: plumber, keywords: ["Plumber"], scanIds: ["scan1"] });
  assert.deepEqual(p.keywords, ["plumber"]);
  assert.equal(p.provider, "dataforseo");
  assert.equal((await getProspect(db, ORG, p.id))?.scanIds[0], "scan1");
  assert.equal(await getProspect(db, "someone-else", p.id), null);

  const token = await shareProspect(db, ORG, p.id, "a".repeat(32));
  assert.equal(token, "a".repeat(32));
  assert.equal(await shareProspect(db, ORG, p.id, "b".repeat(32)), token, "a second share keeps the link");
  const found = await prospectByToken(db, token!);
  assert.ok(found);
  assert.equal(found.orgId, ORG);
  const pub = await prospectBundle(db, found.orgId, found, true);
  assert.equal((pub.prospect as { orgId?: string }).orgId, undefined, "the public bundle doesn't name the workspace");
  assert.equal(pub.prospect.id, "shared");
  assert.deepEqual(pub.prospect.scanIds, []);
  assert.equal(pub.prospect.shareToken, undefined);
  assert.equal(pub.scans[0].cost, 0);
  assert.notEqual(pub.scans[0].id, "scan1");
  await unshareProspect(db, ORG, p.id);
  assert.equal(await prospectByToken(db, token!), null);
});

test("the prospect report scores from the numbers and names the gaps", () => {
  const weak = scan("s1", "plumber", [1, 2, 4, 6, null, null, 15, 18, null]);
  const r = buildProspectReport([weak], null, ["plumber"]);
  assert.ok(r.score != null && r.score > 0 && r.score < 60, `weak score ${r.score}`);
  assert.equal(r.parts.find((p) => p.key === "profile"), undefined, "no audit, no profile part");
  assert.equal(r.competitors[0].name, "Rival Rooter");
  assert.ok(r.competitors.some((c) => c.you));
  const keys = r.moves.map((m) => m.area);
  assert.ok(keys.includes("maps"));
  assert.ok(keys.includes("reviews"));
  assert.ok(r.moves.length <= 4);

  const strong = scan("s2", "plumber", [1, 1, 1, 1, 1, 1, 1, 1, 1]);
  const rs = buildProspectReport([strong], null, ["plumber"]);
  assert.ok(rs.score! > r.score!);
  assert.equal(verdictOf(85), "Strong");
  assert.equal(verdictOf(10), "Poor");

  const waiting = { ...weak, status: "running" as const, points: [] };
  const rw = buildProspectReport([waiting], null, ["plumber"]);
  assert.equal(rw.score, null);
  assert.equal(rw.pending, 9);
  assert.deepEqual(rw.moves, []);
});

test("health rows flag dropping and stale clients and sort empties last", () => {
  const client = { id: plumber.id, business: plumber, label: null, note: null, createdAt: "2026-10-01T00:00:00.000Z", updatedAt: "2026-10-01T00:00:00.000Z" };
  const s = scan("s1", "plumber", [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  const base = { keywords: [{ keyword: "plumber", history: [s], latest: s, now: null as never, before: null, trend: [] }], avgRank: 5, avgRankBefore: 3, avgRankNowComparable: 5, rankTrend: [], runs: [], ai: null, aiBefore: null, audits: [], audit: null, auditBefore: null, scanCount: 1, lastAt: s.createdAt };
  const now = Date.parse("2026-11-25T00:00:00.000Z");
  const row = healthRow(client, base, [], now);
  assert.equal(row.status, "dropping");
  assert.equal(row.rankChange, -2);
  assert.ok(Math.abs(row.top3! - 3 / 9) < 1e-9);

  const old = healthRow(client, { ...base, avgRankBefore: null, avgRankNowComparable: null }, [], Date.parse("2027-02-01T00:00:00.000Z"));
  assert.equal(old.status, "stale");
  const scheduled = healthRow(client, { ...base, avgRankBefore: null, avgRankNowComparable: null }, [{ id: "x", businessId: plumber.id, keyword: "plumber", rule: { every: 1, unit: "week", start: "2026-11-01", time: "09:00", tz: "UTC" }, nextRunAt: "2027-02-03T09:00:00.000Z", active: true, lastScanId: null }], Date.parse("2027-02-01T00:00:00.000Z"));
  assert.equal(scheduled.status, "steady", "a scheduled client isn't stale");
  assert.equal(scheduled.nextRunAt, "2027-02-03T09:00:00.000Z");

  const empty = healthRow({ ...client, id: "b", business: { ...plumber, id: "b", name: "Beta" } }, { ...base, keywords: [], avgRank: null, avgRankBefore: null, avgRankNowComparable: null, lastAt: null }, [], now);
  assert.equal(empty.status, "new");
  assert.deepEqual(sortRows([empty, row], "avgRank", "asc").map((r) => r.client.id), [plumber.id, "b"]);
  assert.deepEqual(sortRows([empty, row], "avgRank", "desc").map((r) => r.client.id), [plumber.id, "b"], "empty stays last");
  assert.equal(bandOf(2.4), "top3");
  assert.equal(bandOf(null), "none");
});
