import assert from "node:assert/strict";
import { test } from "node:test";
import { advanceRun, createRun, loadRun } from "../lib/server/reviews";
import { billedReviews, estimateLines, estimateUsd } from "../tools/reviews/cost";
import { reviewDataFrom } from "../tools/reviews/providers/dataforseo";
import type { ReviewsProvider } from "../tools/reviews/providers/provider";
import { normalizeInput } from "../tools/reviews/run";
import type { Contender, ReviewPoint, ReviewRun } from "../tools/reviews/types";
import { buildReport, coverageOf, fmtHours, insightsOf, neededPerMonth, statsOf, toSummary } from "../tools/reviews/velocity";
import { memoryDb } from "./d1.mjs";

const DAY = 86_400;
const NOW = Math.floor(Date.UTC(2026, 11, 1, 12) / 1000);
const ago = (days: number) => NOW - Math.round(days * DAY);

/** Reviews every `every` days back to `days`, newest first. */
const steady = (every: number, days: number, extra: Partial<ReviewPoint> = {}): ReviewPoint[] => {
  const out: ReviewPoint[] = [];
  for (let d = every / 2; d < days; d += every) out.push({ t: ago(d), s: 5, ...extra });
  return out;
};

const contender = (name: string, reviews: ReviewPoint[], over: Partial<Contender> = {}): Contender => ({ ref: { name }, you: false, status: "done", name, rating: 4.8, total: reviews.length, reviews, ...over });

test("coverage: a short sample of a busy listing only reaches its oldest review", () => {
  const pts = steady(1, 60); // 60 reviews over 60 days
  assert.equal(coverageOf(pts, 100, 900, NOW), Infinity, "fewer than the depth came back: that is all of them");
  const cover = coverageOf(pts.slice(0, 50), 50, 900, NOW);
  assert.ok(cover > 49 && cover < 50, `reaches back ~49.5 days, got ${cover}`);
  assert.equal(coverageOf(pts.slice(0, 50), 50, 50, NOW), Infinity, "as many as the listing has: complete");
  assert.equal(coverageOf([], 50, 0, NOW), Infinity);
});

test("velocity over 90 days, with 30/90 counts and the trend against the 90 before", () => {
  // 2 a week for the last 90 days, 1 a week for the 90 before: pace doubled.
  const recent = steady(3.5, 90);
  const older = steady(7, 90).map((p) => ({ ...p, t: p.t - 90 * DAY }));
  const s = statsOf(contender("A", [...recent, ...older], { total: 500 }), 200, NOW);
  assert.equal(s.in90, recent.length);
  assert.equal(s.in30, recent.filter((p) => NOW - p.t < 30 * DAY).length);
  assert.equal(s.perMonth, +(recent.length / 3).toFixed(1));
  assert.equal(s.estimated, false);
  assert.equal(s.prevPerMonth, +(older.length / 3).toFixed(1));
  assert.ok(s.trend! > 0.8 && s.trend! < 1.2, `about +100%, got ${s.trend}`);
  assert.equal(s.monthly.length, 6);
  assert.equal(s.monthly.reduce((a, b) => a! + b!, 0), recent.length + older.length);
});

test("a sample shorter than 90 days is scaled to a month and flagged estimated; longer windows are unknown, not zero", () => {
  // 1 a day, but only the newest 50 read out of 900.
  const s = statsOf(contender("Busy", steady(1, 50), { total: 900 }), 50, NOW);
  assert.equal(s.in30, 30);
  assert.equal(s.in90, null);
  assert.equal(s.estimated, true);
  assert.ok(Math.abs(s.perMonth! - 30.3) < 0.5, `about 30 a month, got ${s.perMonth}`);
  assert.equal(s.prevPerMonth, null);
  assert.equal(s.trend, null);
  assert.deepEqual(s.monthly.slice(0, 4), [null, null, null, null]);
  assert.equal(s.monthly[5], 30);
  assert.equal(s.monthlyEstimated[5], false);
  // The 30–60 day window is only seen for ~19.5 days: scaled to a month and flagged.
  assert.equal(s.monthlyEstimated[4], true);
  assert.ok(Math.abs(s.monthly[4]! - 30) <= 1, `about 30, got ${s.monthly[4]}`);
});

test("replies: rate over the last 180 days and the median time to reply", () => {
  const pts: ReviewPoint[] = [
    { t: ago(1), s: 5, r: ago(1) + 2 * 3600 },
    { t: ago(5), s: 4, r: ago(5) + 10 * 3600 },
    { t: ago(9), s: 5, r: 0 }, // replied, time unknown: counts for the rate, not the time
    { t: ago(20), s: 1 },
    { t: ago(400), s: 5 }, // outside the window
  ];
  const s = statsOf(contender("R", pts, { total: 5 }), 100, NOW);
  assert.equal(s.replyRate, 3 / 4);
  assert.equal(s.medianReplyHours, 6);
  assert.equal(s.daysSinceLast, 1);
  assert.equal(s.recentRating, 3.75);
  assert.equal(fmtHours(6), "6 h");
  assert.equal(fmtHours(72), "3 d");
  assert.equal(fmtHours(null), "–");
});

test("reviews needed per month to catch #1 in 6 months", () => {
  assert.equal(neededPerMonth({ total: 100 }, { total: 400, perMonth: 10 }), 60); // (400 + 60 − 100) / 6
  assert.equal(neededPerMonth({ total: 500 }, { total: 400, perMonth: 10 }), 0);
  assert.equal(neededPerMonth({ total: null }, { total: 400, perMonth: 10 }), null);
  assert.equal(neededPerMonth({ total: 100 }, null), null);
});

function sampleRun(): ReviewRun {
  const mine = steady(10, 180); // 3 a month
  const fast = steady(3, 180); // 10 a month
  return {
    id: "r1",
    createdAt: new Date(NOW * 1000).toISOString(),
    provider: "dataforseo",
    business: { id: "b", name: "Radiant", address: "", lat: 0, lng: 0 },
    depth: 100,
    priority: "fast",
    competitorSource: "given",
    status: "done",
    contenders: [
      contender("Radiant", mine, { you: true, total: 200, recent: mine.slice(0, 10).map((p, i) => ({ ...p, name: "x", text: "y", ...(i < 4 ? { r: p.t + 3600 } : {}) })) }),
      contender("Fast Co", fast, { total: 900 }),
      contender("Slow Co", steady(45, 180), { total: 150 }),
    ],
    estimate: 0.045,
    cost: 0.03,
    notes: [],
  };
}

test("the report ranks by velocity, finds the leader and says it plainly", () => {
  const r = buildReport(sampleRun());
  assert.deepEqual(r.ranked.map((s) => s.name), ["Fast Co", "Radiant", "Slow Co"]);
  assert.equal(r.leader?.name, "Fast Co");
  assert.equal(r.rival?.name, "Fast Co");
  assert.equal(r.needed, Math.ceil((900 + 10 * 6 - 200) / 6));
  const text = r.insights.map((i) => i.text).join("\n");
  assert.match(text, /Fast Co gets 3\.3× your reviews per month/);
  assert.match(text, /a month would catch Fast Co \(900\) in 6 months/);
  assert.match(text, /6 of your 10 newest reviews have no reply/);
  assert.equal(r.months.length, 6);
  assert.equal(r.months[5], "Nov");

  const s = toSummary(sampleRun());
  assert.equal(s.place, 2);
  assert.equal(s.velocity, 3);
  assert.equal(s.rivalVelocity, 10);
});

test("insights: leading, quiet and slowing down", () => {
  const you = statsOf(contender("Me", [...steady(30, 90).map((p) => ({ ...p, t: p.t - 30 * DAY })), ...steady(5, 90).map((p) => ({ ...p, t: p.t - 90 * DAY }))], { you: true, total: 900 }), 200, NOW);
  const other = statsOf(contender("Them", steady(60, 180), { total: 100 }), 200, NOW);
  const out = insightsOf(you, [other], other, 0);
  const keys = out.map((i) => i.key);
  assert.ok(keys.includes("gap") && out.find((i) => i.key === "gap")!.tone === "good");
  assert.ok(keys.includes("quiet"), "no review in over 21 days");
  assert.ok(keys.includes("trend") && out.find((i) => i.key === "trend")!.text.includes("down"));
});

test("a failed contender is left out of the numbers, not counted as zero", () => {
  const s = statsOf(contender("Gone", [], { status: "failed" }), 100, NOW);
  assert.equal(s.ok, false);
  assert.equal(s.perMonth, null);
});

test("cost: billed per 10 reviews, capped by what the listing has", () => {
  assert.equal(billedReviews(100), 100);
  assert.equal(billedReviews(100, 37), 40);
  assert.equal(billedReviews(100, 0), 10);
  const lines = estimateLines({ depth: 100, priority: "fast", items: [{ name: "A" }, { name: "B", reviews: 30 }] });
  assert.deepEqual(lines.map((l) => l.calls), [100, 30]);
  assert.equal(estimateUsd({ depth: 100, priority: "fast", items: [{ name: "A" }, { name: "B" }, { name: "C" }] }), 0.045);
  assert.equal(estimateUsd({ depth: 100, priority: "standard", items: [{ name: "A" }, { name: "B" }, { name: "C" }] }), 0.0225);
});

test("DataForSEO result parsing keeps dates, stars and replies; text only for the business", () => {
  const result = {
    title: "Radiant Plumbing",
    rating: { value: 4.9, votes_count: 1234 },
    reviews_count: 1240,
    check_url: "https://maps.google.com/?cid=1",
    items: [
      { timestamp: "2026-11-20 10:00:00 +00:00", rating: { value: 5 }, review_text: "Great", profile_name: "Ann", owner_answer: "Thanks!", owner_timestamp: "2026-11-21 10:00:00 +00:00" },
      { timestamp: "2026-11-28 10:00:00 +00:00", rating: { value: 2 }, review_text: "Late", profile_name: "Bo" },
      { timestamp: null },
    ],
  };
  const mine = reviewDataFrom(result, "x", true);
  assert.equal(mine.name, "Radiant Plumbing");
  assert.equal(mine.total, 1240);
  assert.equal(mine.rating, 4.9);
  assert.equal(mine.reviews!.length, 2);
  assert.equal(mine.reviews![0].s, 2, "newest first");
  assert.equal(mine.reviews![1].r! - mine.reviews![1].t, DAY);
  assert.equal(mine.recent![0].text, "Late");
  const theirs = reviewDataFrom(result, "x", false);
  assert.equal(theirs.recent, undefined);
  assert.equal(JSON.stringify(theirs.reviews).includes("Great"), false);
});

test("the stepper posts once, charges once and collects until done", async () => {
  const db = memoryDb();
  let posts = 0;
  let ready = false;
  const provider: ReviewsProvider = {
    id: "dataforseo",
    async post(refs) {
      posts++;
      return refs.map((_, i) => ({ i, taskId: `t${i}`, cost: 0.015 }));
    },
    async collect(c) {
      if (!ready) return { pending: true };
      return { data: { name: c.ref.name, rating: 4.5, total: 10, reviews: steady(9, 90) } };
    },
  };
  const input = normalizeInput({ business: { id: "b1", name: "Radiant", lat: 30, lng: -97 }, competitors: [{ name: "Rival One" }, { name: "Rival Two" }, { name: "radiant" }] });
  assert.equal(input.competitors.length, 2, "the business itself is dropped from its competitors");
  const run = await createRun(db, "org-a", input, provider, new Date(NOW * 1000).toISOString());

  const [a, b] = await Promise.all([advanceRun(db, "org-a", provider, run.id), advanceRun(db, "org-a", provider, run.id)]);
  assert.equal(posts, 1, "two tabs at once still post once");
  assert.ok([a, b].some((s) => s!.run.contenders.every((c) => c.status === "queued")));
  const spent = await db.prepare("SELECT usd FROM spend WHERE org_id = 'org-a' AND tool = 'reviews' AND ref = ?1").bind(run.id).first<{ usd: number }>();
  assert.equal(+spent!.usd.toFixed(3), 0.045);

  const waiting = await advanceRun(db, "org-a", provider, run.id);
  assert.equal(waiting!.run.status, "running");
  assert.ok(waiting!.waitMs > 0);
  ready = true;
  const done = await advanceRun(db, "org-a", provider, run.id);
  assert.equal(done!.run.status, "done");
  assert.equal(done!.run.cost, 0.045);
  assert.equal(posts, 1);
  const stored = await loadRun(db, "org-a", run.id);
  assert.equal(await loadRun(db, "org-b", run.id), null, "another workspace can't read it");
  assert.equal(await advanceRun(db, "org-b", provider, run.id), null, "or move it on");
  assert.equal(stored!.contenders[0].reviews!.length, 10);
  const summary = JSON.parse((await db.prepare("SELECT summary FROM review_runs WHERE id = ?1").bind(run.id).first<{ summary: string }>())!.summary);
  assert.equal(summary.status, "done");
});

test("a post that throws fails the run instead of posting again", async () => {
  const db = memoryDb();
  let posts = 0;
  const provider: ReviewsProvider = {
    id: "dataforseo",
    async post() {
      posts++;
      throw new Error("DataForSEO HTTP 500");
    },
    async collect() {
      return { pending: true };
    },
  };
  const run = await createRun(db, "org-a", normalizeInput({ business: { id: "b1", name: "A", lat: 1, lng: 1 }, competitors: [{ name: "B" }] }), provider);
  const step = await advanceRun(db, "org-a", provider, run.id);
  assert.equal(step!.run.status, "failed");
  await advanceRun(db, "org-a", provider, run.id);
  assert.equal(posts, 1);
});
