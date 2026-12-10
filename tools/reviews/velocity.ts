/**
 * Review velocity: the numbers behind the Reviews tool, worked out from the
 * reviews a run read. Pure functions, no I/O: the page, the share page, the CSV
 * and the MCP text all call `buildReport` on the stored run.
 *
 * Coverage is the one subtle part. A run reads the newest N reviews of each
 * listing. If Google had more than N, the oldest one read marks how far back
 * the sample reaches, and any window longer than that is unknown, not zero.
 * Counts are only reported for windows the sample covers; velocity over a
 * shorter sample is scaled to 30 days and flagged `estimated`.
 */
import type { Contender, ReviewPoint, ReviewRun, RunSummary } from "./types";

const DAY = 86_400;
/** Velocity is measured over the last 90 days and compared with the 90 before. */
export const WINDOW_DAYS = 90;
/** Bars in the head-to-head chart: 30-day windows, oldest first. */
export const MONTHS = 6;
/** "Catch #1 in 6 months." */
export const CATCH_MONTHS = 6;

export interface Stats {
  key: string;
  name: string;
  you: boolean;
  mapsUrl?: string;
  ok: boolean;
  total: number | null;
  rating: number | null;
  /** Reviews read. */
  sample: number;
  /** Days back the sample reaches. Infinity when every review the listing has was read. */
  coverageDays: number;
  /** Reviews in the last 30 / 90 days, or null when the sample doesn't reach that far. */
  in30: number | null;
  in90: number | null;
  /** Reviews per month over the last 90 days (or the whole sample, scaled, when it is shorter). */
  perMonth: number | null;
  /** True when `perMonth` was scaled up from fewer than 90 days. */
  estimated: boolean;
  /** Reviews per month in the 90 days before that, when the sample reaches 180 days. */
  prevPerMonth: number | null;
  /** Change in pace against the 90 days before, as a fraction (−0.4 = 40% slower). */
  trend: number | null;
  /** Reviews in each 30-day window, oldest first; null where the sample doesn't reach. A window the sample reaches part of (a week or more) is scaled up and flagged in `monthlyEstimated`. */
  monthly: (number | null)[];
  monthlyEstimated: boolean[];
  /** Mean stars of the reviews in the last 90 days (or the 10 newest when there are none). */
  recentRating: number | null;
  /** Share of the reviews read (last 180 days) with an owner reply. */
  replyRate: number | null;
  /** Median hours from review to owner reply. */
  medianReplyHours: number | null;
  daysSinceLast: number | null;
}

export interface Insight {
  key: string;
  tone: "good" | "bad" | "neutral";
  text: string;
}

export interface Report {
  /** Everyone, fastest first. */
  ranked: Stats[];
  you: Stats;
  /** The listing with the most reviews other than the business, when it has fewer. */
  leader: Stats | null;
  /** Reviews a month the business needs to draw level with `leader` in CATCH_MONTHS, at the leader's current pace. 0 when it is ahead. */
  needed: number | null;
  /** Fastest competitor. */
  rival: Stats | null;
  insights: Insight[];
  /** Labels for the monthly windows, oldest first ("Jul", …). */
  months: string[];
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/**
 * How far back a sample of `points` (newest first) reaches. When fewer than
 * `depth` came back, or as many as the listing has, that is all of them.
 */
export function coverageOf(points: ReviewPoint[], depth: number, total: number | null, now: number): number {
  if (!points.length) return total ? 0 : Infinity;
  const complete = points.length < depth || (total != null && points.length >= total);
  if (complete) return Infinity;
  const oldest = Math.min(...points.map((p) => p.t));
  return Math.max(0, (now - oldest) / DAY);
}

/** Reviews whose age in days is in [from, to). */
const between = (points: ReviewPoint[], now: number, from: number, to: number) => points.filter((p) => {
  const age = (now - p.t) / DAY;
  return age >= from && age < to;
}).length;

export function statsOf(c: Contender, depth: number, now: number): Stats {
  const points = (c.reviews ?? []).filter((p) => Number.isFinite(p.t) && p.t <= now + DAY);
  const base = { key: c.ref.placeId || c.ref.cid || c.ref.name, name: c.name || c.ref.name, you: c.you, mapsUrl: c.mapsUrl, total: c.total, rating: c.rating };
  if (c.status !== "done") {
    return { ...base, ok: false, sample: 0, coverageDays: 0, in30: null, in90: null, perMonth: null, estimated: false, prevPerMonth: null, trend: null, monthly: Array(MONTHS).fill(null), monthlyEstimated: Array(MONTHS).fill(false), recentRating: null, replyRate: null, medianReplyHours: null, daysSinceLast: null };
  }
  const cover = coverageOf(points, depth, c.total, now);
  const count = (from: number, to: number) => (cover >= to ? between(points, now, from, to) : null);

  const in30 = count(0, 30);
  const in90 = count(0, WINDOW_DAYS);
  let perMonth: number | null;
  let estimated = false;
  if (in90 !== null) perMonth = in90 / (WINDOW_DAYS / 30);
  else if (cover >= 7) {
    // A busy listing: the sample is shorter than 90 days. Scale it to a month.
    perMonth = (points.length / cover) * 30;
    estimated = true;
  } else perMonth = null;
  const prev = count(WINDOW_DAYS, WINDOW_DAYS * 2);
  const prevPerMonth = prev === null ? null : prev / (WINDOW_DAYS / 30);
  const trend = perMonth !== null && prevPerMonth ? (perMonth - prevPerMonth) / prevPerMonth : null;

  const windows = Array.from({ length: MONTHS }, (_, i) => {
    const from = (MONTHS - 1 - i) * 30;
    const exact = count(from, from + 30);
    if (exact !== null) return { n: exact, est: false };
    const seen = cover - from;
    return seen >= 7 ? { n: Math.round((between(points, now, from, cover) / seen) * 30), est: true } : { n: null, est: false };
  });
  const monthly = windows.map((w) => w.n);

  const recent = points.filter((p) => now - p.t < WINDOW_DAYS * DAY);
  const rated = (recent.length ? recent : points.slice(0, 10)).map((p) => p.s).filter((s): s is number => s != null);
  const window = points.filter((p) => now - p.t < WINDOW_DAYS * 2 * DAY);
  const replyPool = window.length ? window : points.slice(0, 20);
  const replied = replyPool.filter((p) => p.r !== undefined);
  const waits = replied.filter((p) => p.r! > 0 && p.r! >= p.t).map((p) => (p.r! - p.t) / 3600);
  const newest = points.length ? Math.max(...points.map((p) => p.t)) : null;

  return {
    ...base,
    ok: true,
    sample: points.length,
    coverageDays: cover,
    in30,
    in90,
    perMonth: perMonth === null ? null : round1(perMonth),
    estimated,
    prevPerMonth: prevPerMonth === null ? null : round1(prevPerMonth),
    trend,
    monthly,
    monthlyEstimated: windows.map((w) => w.est),
    recentRating: rated.length ? Math.round(mean(rated)! * 100) / 100 : null,
    replyRate: replyPool.length ? replied.length / replyPool.length : null,
    medianReplyHours: median(waits),
    daysSinceLast: newest === null ? null : Math.max(0, Math.floor((now - newest) / DAY)),
  };
}

/**
 * Reviews a month needed to draw level with `leader` in `months`, if the
 * leader keeps its pace. 0 when already ahead; null when unknown.
 */
export function neededPerMonth(you: Pick<Stats, "total">, leader: Pick<Stats, "total" | "perMonth"> | null, months = CATCH_MONTHS): number | null {
  if (!leader || you.total == null || leader.total == null) return null;
  const target = leader.total + (leader.perMonth ?? 0) * months;
  return Math.max(0, Math.ceil((target - you.total) / months));
}

const fmt = (n: number) => (n >= 10 || Number.isInteger(n) ? String(Math.round(n)) : n.toFixed(1));
const times = (a: number, b: number) => {
  const x = a / b;
  return x >= 10 ? `${Math.round(x)}×` : `${+x.toFixed(1)}×`;
};
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A few plain sentences, worked out the same way every time. Most important first. */
export function insightsOf(you: Stats, others: Stats[], top: Stats | null, needed: number | null, recentUnanswered?: { unanswered: number; of: number }): Insight[] {
  const out: Insight[] = [];
  const rivals = others.filter((s) => s.ok && s.perMonth !== null).sort((a, b) => b.perMonth! - a.perMonth!);
  const rival = rivals[0];
  if (you.ok && you.perMonth !== null && rival) {
    if (rival.perMonth! > 0 && you.perMonth === 0) out.push({ key: "pace", tone: "bad", text: `${rival.name} gets ${fmt(rival.perMonth!)} reviews a month. You got none in the last 90 days.` });
    else if (you.perMonth > 0 && rival.perMonth! >= you.perMonth * 1.5) out.push({ key: "pace", tone: "bad", text: `${rival.name} gets ${times(rival.perMonth!, you.perMonth)} your reviews per month.` });
    else if (you.perMonth >= rival.perMonth! && you.perMonth > 0) out.push({ key: "pace", tone: "good", text: rival.perMonth! > 0 && you.perMonth >= rival.perMonth! * 1.5 ? `You get ${times(you.perMonth, rival.perMonth!)} the reviews per month of ${rival.name}, the fastest competitor.` : `You get the most reviews per month: ${fmt(you.perMonth)} against ${fmt(rival.perMonth!)} for ${rival.name}.` });
    else if (you.perMonth > 0) out.push({ key: "pace", tone: "neutral", text: `${rival.name} gets ${fmt(rival.perMonth!)} reviews a month to your ${fmt(you.perMonth)}.` });
  }
  if (top && needed !== null && you.total != null && top.total != null) {
    if (top.total > you.total && needed > 0) out.push({ key: "gap", tone: needed > (you.perMonth ?? 0) ? "bad" : "neutral", text: `${plural(needed, "review")} a month would catch ${top.name} (${top.total.toLocaleString("en-US")}) in ${CATCH_MONTHS} months${you.perMonth !== null ? `. You get ${fmt(you.perMonth)} now.` : "."}` });
    else if (top.total <= you.total) out.push({ key: "gap", tone: "good", text: you.total === top.total ? `You are level with ${top.name} on reviews.` : `You have the most reviews, ${(you.total - top.total).toLocaleString("en-US")} more than ${top.name}.` });
  }
  if (recentUnanswered && recentUnanswered.unanswered > 0) out.push({ key: "replies", tone: recentUnanswered.unanswered / recentUnanswered.of > 0.3 ? "bad" : "neutral", text: `${recentUnanswered.unanswered} of your ${recentUnanswered.of} newest reviews have no reply.` });
  else if (you.replyRate !== null) {
    const theirs = mean(others.filter((o) => o.replyRate !== null).map((o) => o.replyRate!));
    if (theirs !== null && you.replyRate + 0.15 < theirs) out.push({ key: "replies", tone: "bad", text: `You reply to ${Math.round(you.replyRate * 100)}% of reviews; competitors average ${Math.round(theirs * 100)}%.` });
  }
  if (you.daysSinceLast !== null && you.daysSinceLast > 21) out.push({ key: "quiet", tone: "bad", text: `No new review in ${you.daysSinceLast} days.` });
  if (you.trend !== null && Math.abs(you.trend) >= 0.25 && (you.prevPerMonth ?? 0) >= 1) {
    const p = Math.round(Math.abs(you.trend) * 100);
    out.push({ key: "trend", tone: you.trend < 0 ? "bad" : "good", text: `Your review pace is ${you.trend < 0 ? "down" : "up"} ${p}% on the 90 days before.` });
  }
  if (you.recentRating !== null && you.rating !== null && you.recentRating <= you.rating - 0.25 && (you.in90 ?? 0) >= 3) out.push({ key: "rating", tone: "bad", text: `Recent reviews average ${you.recentRating.toFixed(1)} stars, below your ${you.rating.toFixed(1)} overall.` });
  return out;
}

const monthFmt = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" });

/** Labels for the 30-day windows: the month each one mostly falls in. */
export function monthLabels(now: number): string[] {
  return Array.from({ length: MONTHS }, (_, i) => monthFmt.format(new Date((now - ((MONTHS - 1 - i) * 30 + 15) * DAY) * 1000)));
}

/** When the reviews were read, epoch seconds: the run's time. */
export const runNow = (run: Pick<ReviewRun, "createdAt" | "postedAt">) => Math.floor(Date.parse(run.postedAt ?? run.createdAt) / 1000);

export function buildReport(run: ReviewRun): Report {
  const now = runNow(run);
  const all = run.contenders.map((c) => statsOf(c, run.depth, now));
  const you = all.find((s) => s.you) ?? all[0];
  const others = all.filter((s) => s !== you);
  const ranked = [...all].sort((a, b) => (b.perMonth ?? -1) - (a.perMonth ?? -1) || (b.total ?? 0) - (a.total ?? 0));
  const top = others.filter((o) => o.total != null).sort((a, b) => b.total! - a.total!)[0] ?? null;
  const leader = top && you.total != null && top.total! > you.total ? top : null;
  const needed = !top || you.total == null ? null : leader ? neededPerMonth(you, leader) : 0;
  const rival = others.filter((o) => o.ok && o.perMonth !== null).sort((a, b) => b.perMonth! - a.perMonth!)[0] ?? null;
  const mine = run.contenders.find((c) => c.you);
  const newest = mine?.recent?.slice(0, 10);
  const unanswered = newest?.length ? { unanswered: newest.filter((r) => r.r === undefined).length, of: newest.length } : undefined;
  return { ranked, you, leader, needed, rival, insights: insightsOf(you, others, top, needed, unanswered), months: monthLabels(now) };
}

/** Where the business stands among everyone by velocity (1 = fastest). */
export const placeOf = (report: Report) => {
  const i = report.ranked.findIndex((s) => s.you);
  return i < 0 || report.you.perMonth === null ? null : i + 1;
};

export function toSummary(run: ReviewRun): RunSummary {
  const report = buildReport(run);
  return {
    id: run.id,
    createdAt: run.createdAt,
    provider: run.provider,
    business: run.business,
    status: run.status,
    velocity: report.you.perMonth,
    rivalVelocity: report.rival?.perMonth ?? null,
    place: placeOf(report),
    businesses: run.contenders.length,
    done: run.contenders.filter((c) => c.status === "done" || c.status === "failed").length,
    cost: run.cost,
  };
}

/** "3 h", "2 d": a reply time for a table cell. */
export function fmtHours(h: number | null) {
  if (h === null) return "–";
  if (h < 1) return "<1 h";
  if (h < 48) return `${Math.round(h)} h`;
  return `${Math.round(h / 24)} d`;
}
