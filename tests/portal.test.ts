import assert from "node:assert/strict";
import { test } from "node:test";
import { applyPortalPatch, buildPortal, DEFAULT_PORTAL, PortalInputError, rankSummary, rivalsOf, summarySentence, visibleKeywords, weekEnds, weeklyTrend, type PortalInput, type PortalSettings } from "../lib/clients/portal";
import { addClient, deleteClient } from "../lib/server/clients";
import { loadPortal, portalState, portalToken, readPortal, rotateToken, updatePortal } from "../lib/server/portal";
import { scanUpsert } from "../lib/server/d1";
import type { Scan } from "../tools/geogrid/types";
import { memoryDb } from "./d1.mjs";

const plumber = { id: "ChIJplumber", name: "Austin Plumbing Co", address: "2110 S Lamar Blvd, Austin, TX", lat: 30.25, lng: -97.77 };
const DAY = 86_400_000;
const END = Date.parse("2026-12-07T10:00:00Z");

/** A lite 3×3 scan where the business ranks `rank` at every point, `daysAgo` before END. */
function scan(id: string, keyword: string, daysAgo: number, rank: number | null, extra: Partial<Scan> = {}): Scan {
  return {
    id,
    runId: id,
    createdAt: new Date(END - daysAgo * DAY).toISOString(),
    business: plumber,
    keyword,
    grid: { shape: "square", size: 3, spacing: 1, unit: "mi", center: { lat: 30.25, lng: -97.77 }, disabled: [] },
    depth: 20,
    zoom: 13,
    provider: "dataforseo",
    places: [{ key: "you", name: plumber.name }],
    points: Array.from({ length: 9 }, (_, i) => ({ i, lat: 30, lng: -97, ranked: [], rank })),
    targetIdx: 0,
    openAtScan: null,
    status: "complete",
    total: 9,
    cost: 0.18,
    costSource: "actual",
    schedule: "once",
    key: "platform",
    lite: true,
    ...extra,
  };
}

const input = (settings: PortalSettings, scans: Scan[], extra: Partial<PortalInput> = {}): PortalInput => ({ business: plumber, settings, scans, audits: [], reviews: null, citations: null, ai: [], schedules: [], now: END, ...extra });

/** "plumber near me" climbs from 8 to 3 over three weeks; "drain cleaning" slips from 4 to 6. */
const SCANS = [scan("a1", "plumber near me", 21, 8), scan("a2", "plumber near me", 14, 6), scan("a3", "plumber near me", 7, 5), scan("a4", "plumber near me", 0, 3), scan("b1", "drain cleaning", 21, 4), scan("b2", "drain cleaning", 0, 6)];

test("portal settings start with everything on", () => {
  assert.equal(DEFAULT_PORTAL.on, true);
  assert.ok(Object.values(DEFAULT_PORTAL.sections).every(Boolean));
  assert.equal(DEFAULT_PORTAL.past, true);
  assert.equal(DEFAULT_PORTAL.pdf, true);
  assert.deepEqual(DEFAULT_PORTAL.hiddenKeywords, []);
});

test("a patch changes only what it names, and keeps one section and one keyword on", () => {
  const next = applyPortalPatch(DEFAULT_PORTAL, { sections: { reviews: false }, pdf: false });
  assert.equal(next.sections.reviews, false);
  assert.equal(next.sections.heatmaps, true);
  assert.equal(next.pdf, false);
  assert.equal(DEFAULT_PORTAL.sections.reviews, true, "the defaults are not changed in place");

  const allOff = { heatmaps: false, trend: false, audit: false, reviews: false, citations: false, ai: false };
  assert.throws(() => applyPortalPatch(DEFAULT_PORTAL, { sections: allOff }), PortalInputError);
  assert.throws(() => applyPortalPatch(DEFAULT_PORTAL, { sections: { ...allOff, rivals: true } }), PortalInputError, "competitors alone show nothing");
  assert.throws(() => applyPortalPatch(DEFAULT_PORTAL, { sections: { maps: false } }), PortalInputError);
  assert.throws(() => applyPortalPatch(DEFAULT_PORTAL, { on: "yes" }), PortalInputError);

  const hidden = applyPortalPatch(DEFAULT_PORTAL, { hiddenKeywords: [" drain cleaning ", "drain cleaning"] }, ["plumber near me", "drain cleaning"]);
  assert.deepEqual(hidden.hiddenKeywords, ["drain cleaning"], "trimmed and deduped");
  assert.throws(() => applyPortalPatch(DEFAULT_PORTAL, { hiddenKeywords: ["plumber near me", "drain cleaning"] }, ["plumber near me", "drain cleaning"]), PortalInputError);
  assert.deepEqual(visibleKeywords(["plumber near me", "drain cleaning"], hidden.hiddenKeywords), ["plumber near me"]);
});

test("the weekly trend takes each keyword's newest scan by the end of each week", () => {
  const ends = weekEnds(END, 4);
  const histories = [SCANS.slice(0, 4), SCANS.slice(4)];
  // Week by week: (8+4)/2, (6+4)/2, (5+4)/2, (3+6)/2.
  assert.deepEqual(weeklyTrend(histories, ends), [6, 5, 4.5, 4.5]);
  assert.deepEqual(weeklyTrend([SCANS.slice(0, 4)], weekEnds(END, 6)), [null, null, 8, 6, 5, 3], "weeks before the first scan are empty");
});

test("the summary sentence is built from the real numbers", () => {
  const up = rankSummary([8, 6, 5, 3], [{ keyword: "plumber near me", change: 2 }, { keyword: "drain cleaning", change: -2 }]);
  assert.deepEqual(up, { avg: 3, moved: 5, weeks: 4, way: "up", best: "plumber near me", keywords: 2 });
  assert.equal(summarySentence(up!).map((p) => p.text).join(""), "You moved up 5.0 spots on Google Maps in the last 4 weeks. Your average rank is now 3.0, and plumber near me climbed the most lately.");
  assert.deepEqual(summarySentence(up!).find((p) => p.tone === "good"), { text: "5.0 spots", tone: "good" });

  const down = rankSummary([null, 3, 4.25], [{ keyword: "drain cleaning", change: -1.25 }]);
  assert.equal(down?.way, "down");
  assert.equal(down?.weeks, 2, "the trend counts from its first week with data");
  assert.equal(summarySentence(down!).map((p) => p.text).join(""), "You slipped 1.3 spots on Google Maps in the last 2 weeks. Your average rank is now 4.3.");

  const flat = rankSummary([4, 4.02], []);
  assert.equal(flat?.way, "flat");
  assert.match(summarySentence(flat!).map((p) => p.text).join(""), /held steady in the last 2 weeks/);

  const one = rankSummary([2.5], [{ keyword: "plumber near me", change: null }]);
  assert.equal(one?.moved, null);
  assert.equal(summarySentence(one!).map((p) => p.text).join(""), "Your average rank on Google Maps is 2.5 over 1 keyword.");
  assert.equal(rankSummary([null, null], []), null);
});

test("the portal leaves hidden keywords out of the maps, the trend and the summary", () => {
  const all = buildPortal(input(DEFAULT_PORTAL, SCANS));
  assert.deepEqual(all.keywords.map((k) => k.keyword), ["drain cleaning", "plumber near me"]);
  assert.deepEqual(all.trend.slice(-2), [4.5, 4.5]);
  assert.equal(all.summary?.avg, 4.5);

  const settings = applyPortalPatch(DEFAULT_PORTAL, { hiddenKeywords: ["drain cleaning"] });
  const p = buildPortal(input(settings, SCANS));
  assert.deepEqual(p.keywords.map((k) => k.keyword), ["plumber near me"]);
  assert.ok(!JSON.stringify(p).includes("drain cleaning"), "a hidden keyword never reaches the page");
  assert.deepEqual(p.trend.slice(-4), [8, 6, 5, 3]);
  assert.deepEqual(p.summary, { avg: 3, moved: 5, weeks: 4, way: "up", best: "plumber near me", keywords: 1 });
  assert.equal(p.sections.heatmaps, true);
  assert.equal(p.sections.trend, true);
});

test("scans reach the page stripped, and past scans only when that is on", () => {
  const p = buildPortal(input(DEFAULT_PORTAL, SCANS));
  const kw = p.keywords.find((k) => k.keyword === "plumber near me")!;
  assert.equal(kw.scans.length, 4);
  assert.equal(kw.change, 2);
  for (const s of kw.scans) {
    assert.equal(s.cost, 0);
    assert.equal(s.costSource, undefined);
    assert.equal(s.key, undefined);
    assert.equal(s.runId, "shared");
    assert.ok(!["a1", "a2", "a3", "a4"].includes(s.id), "no real ids");
  }
  const noPast = buildPortal(input(applyPortalPatch(DEFAULT_PORTAL, { past: false }), SCANS));
  assert.deepEqual(noPast.keywords.map((k) => k.scans.length), [1, 1]);
  assert.equal(noPast.keywords.find((k) => k.keyword === "plumber near me")!.change, 2, "the change still shows");
  assert.equal(noPast.past, false);
});

test("sections that are off, or have nothing to show, are left out", () => {
  const off = buildPortal(input(applyPortalPatch(DEFAULT_PORTAL, { sections: { heatmaps: false, trend: false } }), SCANS));
  assert.equal(off.keywords.length, 0);
  assert.equal(off.summary, null, "no rank sections, no rank sentence");
  assert.equal(off.sections.heatmaps, false);
  assert.equal(off.sections.audit, false, "on, but no audit yet");

  const noTrend = buildPortal(input(applyPortalPatch(DEFAULT_PORTAL, { sections: { trend: false } }), SCANS));
  assert.deepEqual(noTrend.trend, []);
  assert.deepEqual(noTrend.weeks, []);
  assert.equal(noTrend.summary?.avg, 4.5, "the sentence still gives the rank now");

  const first = buildPortal(input(DEFAULT_PORTAL, [scan("x", "plumber near me", 0, 2)]));
  assert.equal(first.sections.trend, false, "one week is not a trend");
  assert.equal(first.sections.heatmaps, true);

  const ai = { id: "r", createdAt: new Date(END).toISOString(), business: plumber, domain: null, area: "Austin, TX", prompts: ["a", "b"], engines: ["chatgpt" as const], mode: "live" as const, provider: "mock" as const, status: "complete" as const, total: 2, done: 2, estimate: 0, cost: 0.4, metrics: { answered: 2, mentioned: 1, failed: 0, score: 0.5, avgPosition: 2, byEngine: [{ engine: "chatgpt" as const, answered: 2, mentioned: 1 }] } };
  const withAi = buildPortal(input(DEFAULT_PORTAL, SCANS, { ai: [ai] }));
  assert.equal(withAi.sections.ai, true);
  assert.deepEqual(withAi.ai?.engines, [{ label: "ChatGPT", mentioned: 1, answered: 2 }]);
  assert.equal(buildPortal(input(applyPortalPatch(DEFAULT_PORTAL, { sections: { ai: false } }), SCANS, { ai: [ai] })).ai, null);
});

test("the next update comes from the shown keywords' active repeats", () => {
  const schedules = [
    { keyword: "drain cleaning", nextRunAt: new Date(END + 2 * DAY).toISOString(), active: true },
    { keyword: "plumber near me", nextRunAt: new Date(END + 5 * DAY).toISOString(), active: true },
  ];
  assert.equal(buildPortal(input(DEFAULT_PORTAL, SCANS, { schedules })).nextAt, schedules[0].nextRunAt);
  assert.equal(buildPortal(input(applyPortalPatch(DEFAULT_PORTAL, { hiddenKeywords: ["drain cleaning"] }), SCANS, { schedules })).nextAt, schedules[1].nextRunAt);
});

test("competitors: the best three and where the client stands", () => {
  const full = scan("f", "plumber near me", 0, null, {
    lite: false,
    places: [{ key: "you", name: "You" }, { key: "a", name: "Alpha" }, { key: "b", name: "Bravo" }, { key: "c", name: "Charlie" }, { key: "d", name: "Delta" }],
    // Everywhere: Alpha 1st, Bravo 2nd, you 3rd, Charlie 4th, Delta 5th.
    points: Array.from({ length: 9 }, (_, i) => ({ i, lat: 30, lng: -97, ranked: [1, 2, 0, 3, 4] })),
  });
  const r = rivalsOf(full);
  assert.deepEqual(r?.you, { place: 3, avg: 3 });
  assert.deepEqual(r?.top.map((x) => [x.name, x.place]), [["Alpha", 1], ["Bravo", 2], ["Charlie", 4]]);
  assert.equal(rivalsOf(scan("l", "k", 0, 3)), null, "lite scans have no competitors");
});

test("portal storage: defaults, saves, a new link, scoped to the workspace", async () => {
  const db = memoryDb();
  await addClient(db, "org-a", { business: plumber });
  for (const s of SCANS) await scanUpsert(db, "org-a", s).run();
  await scanUpsert(db, "org-b", { ...scan("z1", "secret keyword", 0, 1), business: plumber }).run();

  assert.deepEqual(await readPortal(db, "org-a", plumber.id), DEFAULT_PORTAL);
  const start = await portalState(db, "org-a", plumber.id);
  assert.equal(start.on, false, "no link yet");
  assert.deepEqual(start.keywords, ["drain cleaning", "plumber near me"]);

  let n = 0;
  const token = () => `tok${String(++n).padStart(29, "x")}`;
  const on = await updatePortal(db, "org-a", plumber.id, { on: true }, token);
  assert.equal(on.on, true);
  assert.equal(on.token, "tok" + "x".repeat(28) + "1");
  const again = await updatePortal(db, "org-a", plumber.id, { on: false }, token);
  assert.equal(again.on, false);
  assert.equal(again.token, on.token, "off keeps the link, so on brings it back");
  assert.equal((await updatePortal(db, "org-a", plumber.id, { on: true }, token)).token, on.token);
  await assert.rejects(updatePortal(db, "org-a", plumber.id, { hiddenKeywords: ["drain cleaning", "plumber near me"] }, token), PortalInputError);
  await updatePortal(db, "org-a", plumber.id, { hiddenKeywords: ["drain cleaning"], sections: { reviews: false } }, token);
  const saved = await readPortal(db, "org-a", plumber.id);
  assert.deepEqual(saved.hiddenKeywords, ["drain cleaning"]);
  assert.equal(saved.sections.reviews, false);
  assert.deepEqual(await readPortal(db, "org-b", plumber.id), DEFAULT_PORTAL, "another workspace has its own switches");

  const rotated = await rotateToken(db, "org-a", plumber.id, token());
  assert.notEqual(rotated, on.token);
  assert.equal(await portalToken(db, "org-a", plumber.id), rotated);

  const data = await loadPortal(db, "org-a", null, plumber.id, saved, END);
  assert.deepEqual(data.keywords.map((k) => k.keyword), ["plumber near me"]);
  assert.ok(!JSON.stringify(data).includes("secret keyword"), "never another workspace's scans");
  assert.equal(data.name, plumber.name);

  await deleteClient(db, "org-a", plumber.id);
  assert.equal(await portalToken(db, "org-a", plumber.id), null, "removing the client turns its link off");
  assert.deepEqual(await readPortal(db, "org-a", plumber.id), DEFAULT_PORTAL);
});

test("the API's client: a new client's portal is on with a link; changes and a new link", async () => {
  const { addClientWithPortal, changePortal, portalLinks } = await import("../lib/server/client-api");
  const db = memoryDb();
  const origin = "https://app.test";
  const made = await addClientWithPortal(db, "org-a", { business: plumber }, origin);
  assert.equal(made.created, true);
  assert.equal(made.portal.on, true, "on by default");
  assert.match(made.portal.url ?? "", /^https:\/\/app\.test\/share\/[A-Za-z0-9_-]{32}$/);

  const again = await addClientWithPortal(db, "org-a", { business: plumber, label: "Retainer" }, origin);
  assert.equal(again.created, false);
  assert.equal(again.portal.url, made.portal.url, "adding it again keeps the link");

  const off = await changePortal(db, "org-a", plumber.id, { on: false, pdf: false }, origin);
  assert.equal(off.on, false);
  assert.equal(off.settings.pdf, false);
  assert.equal(off.url, made.portal.url, "off keeps the link");
  assert.deepEqual([...(await portalLinks(db, "org-a", origin))], [[plumber.id, { on: false, url: made.portal.url }]]);

  const fresh = await changePortal(db, "org-a", plumber.id, { on: true, newLink: true }, origin);
  assert.equal(fresh.on, true);
  assert.notEqual(fresh.url, made.portal.url, "a new address");
  await assert.rejects(changePortal(db, "org-a", plumber.id, { sections: { nope: true } }, origin), PortalInputError);
  assert.equal((await portalLinks(db, "org-b", origin)).size, 0, "another workspace sees none");
});
