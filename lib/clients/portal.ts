/**
 * The client portal: the public page behind a client's link (app/share/[token]),
 * and the switches in the client's Settings tab that decide what it shows.
 *
 * Settings: what is on, with everything on by default (a business link before
 * portals showed it all). The portal's numbers: built here from the stored scans,
 * audit, reviews run, citation check and AI check, with hidden keywords and
 * sections left out before anything is counted, so they never reach the page.
 *
 * Pure (relative imports only): the server, the browser and the tests share it.
 */
import { keywordHistories, pooled } from "../geogrid/portfolio";
import { competitorStats, scanMetrics } from "../../tools/geogrid/grid";
import { sameVariant, toSummary, type ScanSummary } from "../../tools/geogrid/scan";
import { buildReport as auditReport } from "../../tools/gbp-audit/report";
import { buildReport as citationReport, verdictOf } from "../../tools/citations/report";
import { DIRECTORY } from "../../tools/citations/directories";
import { buildReport as reviewReport } from "../../tools/reviews/velocity";
import { ENGINES } from "../../tools/ai-visibility/engines";
import type { Audit } from "../../tools/gbp-audit/types";
import type { CitationRun, Field } from "../../tools/citations/types";
import type { ReviewRun } from "../../tools/reviews/types";
import type { AiRun } from "../../tools/ai-visibility/types";
import type { Business, Scan } from "../../tools/geogrid/types";

/* ───────────── Settings ───────────── */

export type PortalSection = "heatmaps" | "trend" | "audit" | "reviews" | "citations" | "ai" | "rivals";
export const SECTIONS: PortalSection[] = ["heatmaps", "trend", "audit", "reviews", "citations", "ai", "rivals"];
/** Top competitors sit inside Heatmaps, so they alone can't be the one section left on. */
export const MAIN_SECTIONS: PortalSection[] = ["heatmaps", "trend", "audit", "reviews", "citations", "ai"];

export interface PortalSettings {
  /** Off: the link shows "This report is off" and keeps its address. */
  on: boolean;
  sections: Record<PortalSection, boolean>;
  /** Keywords left off the portal, and out of its numbers. */
  hiddenKeywords: string[];
  /** The client can step back through older scans. */
  past: boolean;
  /** A Download PDF button. */
  pdf: boolean;
}

export const DEFAULT_PORTAL: PortalSettings = {
  on: true,
  sections: { heatmaps: true, trend: true, audit: true, reviews: true, citations: true, ai: true, rivals: true },
  hiddenKeywords: [],
  past: true,
  pdf: true,
};

export const MAX_HIDDEN = 200;
const MAX_KEYWORD = 200;

export class PortalInputError extends Error {}

const bool = (v: unknown, name: string) => {
  if (typeof v !== "boolean") throw new PortalInputError(`\`${name}\` must be true or false.`);
  return v;
};

/**
 * A change to a client's portal: `{ on?, sections?: { heatmaps?: … }, hiddenKeywords?, past?, pdf? }`.
 * Fields left out stay as they are. `keywords` are the client's keywords today: the last
 * one can't be hidden, as the last section can't be turned off.
 */
export function applyPortalPatch(current: PortalSettings, patch: unknown, keywords: string[] = []): PortalSettings {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) throw new PortalInputError("Send the settings as a JSON object.");
  const p = patch as Record<string, unknown>;
  const next: PortalSettings = { ...current, sections: { ...current.sections }, hiddenKeywords: [...current.hiddenKeywords] };
  if (p.on !== undefined) next.on = bool(p.on, "on");
  if (p.past !== undefined) next.past = bool(p.past, "past");
  if (p.pdf !== undefined) next.pdf = bool(p.pdf, "pdf");
  if (p.sections !== undefined) {
    if (!p.sections || typeof p.sections !== "object" || Array.isArray(p.sections)) throw new PortalInputError("`sections` must be an object of switches.");
    for (const [k, v] of Object.entries(p.sections as Record<string, unknown>)) {
      if (!SECTIONS.includes(k as PortalSection)) throw new PortalInputError(`There is no "${k}" section.`);
      next.sections[k as PortalSection] = bool(v, `sections.${k}`);
    }
    if (!MAIN_SECTIONS.some((s) => next.sections[s])) throw new PortalInputError("Keep at least one section on the portal.");
  }
  if (p.hiddenKeywords !== undefined) {
    if (!Array.isArray(p.hiddenKeywords) || p.hiddenKeywords.some((k) => typeof k !== "string")) throw new PortalInputError("`hiddenKeywords` must be a list of keywords.");
    const list = [...new Set((p.hiddenKeywords as string[]).map((k) => k.trim().slice(0, MAX_KEYWORD)).filter(Boolean))];
    if (list.length > MAX_HIDDEN) throw new PortalInputError(`Hide at most ${MAX_HIDDEN} keywords.`);
    if (keywords.length && keywords.every((k) => list.includes(k))) throw new PortalInputError("Keep at least one keyword on the portal. Or turn Heatmaps off.");
    next.hiddenKeywords = list;
  }
  return next;
}

/** The keywords the portal shows, in the order given. */
export const visibleKeywords = (keywords: string[], hidden: string[]) => keywords.filter((k) => !hidden.includes(k));

/* ───────────── The portal's data ───────────── */

export interface PortalRivals {
  /** The three best competitors, best first. */
  top: { name: string; avg: number; place: number }[];
  /** The client's own place among everyone found, 1 = best. */
  you: { place: number; avg: number };
}

export interface PortalKeyword {
  keyword: string;
  /** Oldest first. Only the newest one when past scans are off. Wire format: read with fromSummary. */
  scans: ScanSummary[];
  /** Parallel to `scans`. Null when Top competitors is off or a scan has no competitor data. */
  rivals: (PortalRivals | null)[];
  /** Average rank change since the scan before the newest. Positive = better. */
  change: number | null;
  /** Average rank at the end of each of `PortalData.weeks`. Empty when the trend is off. */
  weekly: (number | null)[];
}

export interface PortalAudit {
  at: string;
  score: number;
  change: number | null;
  rivalScore: number | null;
  competitors: number;
  /** The fixes worth most, up to three. */
  fixes: { title: string; you: string; them: string | null }[];
  more: number;
  /** Items with no gap. */
  ok: number;
}

export interface PortalReviews {
  at: string;
  rating: number | null;
  total: number | null;
  in30: number | null;
  replyRate: number | null;
  /** How the stars split in the newest reviews read: 5 down to 1. */
  stars: [number, number, number, number, number];
  sample: number;
}

export interface PortalCitations {
  at: string;
  live: number;
  checked: number;
  good: number;
  toFix: number;
  missing: number;
  /** Listings to fix first, then the ones to add. Up to four. */
  items: { name: string; kind: "fix" | "add"; fields: Field[] }[];
}

export interface PortalAi {
  at: string;
  /** 0–1. */
  score: number;
  /** Percentage points since the check before. */
  change: number | null;
  mentioned: number;
  answered: number;
  prompts: number;
  area: string;
  engines: { label: string; mentioned: number; answered: number }[];
}

export interface RankSummary {
  /** Average rank now. */
  avg: number;
  /** First week's average minus now: positive = moved up. Null with one week of data. */
  moved: number | null;
  /** Weeks the trend covers. */
  weeks: number;
  way: "up" | "down" | "flat" | null;
  /** The keyword that climbed most since its scan before, when one did. */
  best: string | null;
  keywords: number;
}

export interface PortalData {
  name: string;
  /** What the page shows: on in the settings and with something to show. */
  sections: Record<PortalSection, boolean>;
  past: boolean;
  pdf: boolean;
  /** Newest result on the page. */
  updatedAt: string | null;
  /** Next repeating scan of a keyword on the page. */
  nextAt: string | null;
  demo: boolean;
  keywords: PortalKeyword[];
  /** The end of each week the trend covers, oldest first. */
  weeks: string[];
  /** Average rank over every keyword at the end of each week. */
  trend: (number | null)[];
  summary: RankSummary | null;
  audit: PortalAudit | null;
  reviews: PortalReviews | null;
  citations: PortalCitations | null;
  ai: PortalAi | null;
}

export interface PortalInput {
  business: Business;
  settings: PortalSettings;
  /** Finished scans of the business, any order. */
  scans: Scan[];
  /** Newest first: the newest is shown, the one before gives the change. */
  audits: Audit[];
  reviews: ReviewRun | null;
  citations: CitationRun | null;
  /** Newest scored checks first. */
  ai: AiRun[];
  /** Repeat rules of the business's keywords. */
  schedules: { keyword: string; nextRunAt: string; active: boolean }[];
  now?: number;
}

export const TREND_WEEKS = 12;
const WEEK = 7 * 86_400_000;
/** A scan a few hours after a week's end still counts for it: weekly runs drift. */
const SLACK = 12 * 3_600_000;

/** What leaves the server: no ids, costs, keys or schedule. */
function stripScan(s: ScanSummary, id: string): ScanSummary {
  return { ...s, id, runId: "shared", cost: 0, costSource: undefined, schedule: "once", key: undefined, queued: undefined };
}

/** The best competitors of a scan and where the client stands among them. Null on lite scans. */
export function rivalsOf(scan: Scan, max = 3): PortalRivals | null {
  if (scan.lite || scan.places.length < 2) return null;
  const stats = competitorStats(scan);
  const youAt = stats.findIndex((c) => c.idx === scan.targetIdx);
  if (youAt === -1) return null;
  const top = stats
    .map((c, i) => ({ c, place: i + 1 }))
    .filter(({ c }) => c.idx !== scan.targetIdx)
    .slice(0, max)
    .map(({ c, place }) => ({ name: scan.places[c.idx].name, avg: c.avgRank, place }));
  return { top, you: { place: youAt + 1, avg: stats[youAt].avgRank } };
}

/** Week ends, oldest first: the newest scan's time, then a week back each. */
export function weekEnds(newest: number, weeks = TREND_WEEKS): number[] {
  return Array.from({ length: weeks }, (_, i) => newest - (weeks - 1 - i) * WEEK);
}

/** The newest scan of a history at the end of a week, or null before its first. */
const at = (history: Scan[], end: number) => {
  let out: Scan | null = null;
  for (const s of history) if (Date.parse(s.createdAt) <= end + SLACK) out = s;
  return out;
};

/** Average rank over every keyword at each week end (each keyword's newest scan by then). */
export function weeklyTrend(histories: Scan[][], ends: number[]): (number | null)[] {
  return ends.map((end) => {
    const got = histories.map((h) => at(h, end)).filter((s): s is Scan => s !== null);
    return got.length ? pooled(got).avgRank : null;
  });
}

/** One keyword's average rank at each week end. */
export const keywordWeekly = (history: Scan[], ends: number[]) => ends.map((end) => {
  const s = at(history, end);
  return s ? scanMetrics(s).avgRank : null;
});

/** The numbers behind the sentence at the top of the portal. */
export function rankSummary(trend: (number | null)[], keywords: { keyword: string; change: number | null }[]): RankSummary | null {
  const vals = trend.filter((v): v is number => v !== null);
  if (!vals.length) return null;
  const avg = vals[vals.length - 1];
  const first = trend.findIndex((v) => v !== null);
  const moved = vals.length > 1 ? vals[0] - avg : null;
  const shown = moved === null ? null : Math.round(moved * 10) / 10;
  const way = shown === null ? null : shown > 0 ? "up" : shown < 0 ? "down" : "flat";
  const best = [...keywords].filter((k) => k.change !== null && k.change >= 0.05).sort((a, b) => b.change! - a.change!)[0];
  return { avg, moved, weeks: trend.length - first, way, best: best?.keyword ?? null, keywords: keywords.length };
}

export type SentencePart = { text: string; tone?: "good" | "bad" | "strong" };

const spots = (n: number) => `${n.toFixed(1)} spot${n.toFixed(1) === "1.0" ? "" : "s"}`;

/** "You moved up 2.3 spots on Google Maps in the last 12 weeks…", in parts the page can colour. */
export function summarySentence(s: RankSummary): SentencePart[] {
  const weeks = `in the last ${s.weeks} week${s.weeks === 1 ? "" : "s"}`;
  const now: SentencePart[] = [{ text: " Your average rank is now " }, { text: s.avg.toFixed(1), tone: "strong" }];
  if (s.way === "up") {
    const tail: SentencePart[] = s.best ? [{ text: ", and " }, { text: s.best, tone: "strong" }, { text: " climbed the most lately." }] : [{ text: "." }];
    return [{ text: "You moved up " }, { text: spots(s.moved!), tone: "good" }, { text: ` on Google Maps ${weeks}.` }, ...now, ...tail];
  }
  if (s.way === "down") return [{ text: "You slipped " }, { text: spots(-s.moved!), tone: "bad" }, { text: ` on Google Maps ${weeks}.` }, ...now, { text: "." }];
  if (s.way === "flat") return [{ text: `Your rank on Google Maps held steady ${weeks}.` }, { text: " Your average rank is " }, { text: s.avg.toFixed(1), tone: "strong" }, { text: "." }];
  return [{ text: "Your average rank on Google Maps is " }, { text: s.avg.toFixed(1), tone: "strong" }, { text: ` over ${s.keywords} keyword${s.keywords === 1 ? "" : "s"}.` }];
}

function auditView(audits: Audit[]): PortalAudit | null {
  const a = audits[0];
  if (!a) return null;
  const r = auditReport(a);
  const before = audits[1] ? auditReport(audits[1]).score : null;
  return {
    at: a.createdAt,
    score: r.score,
    change: before === null ? null : r.score - before,
    rivalScore: r.rivalScore,
    competitors: a.competitors.length,
    fixes: r.fixes.slice(0, 3).map((f) => ({ title: f.title, you: f.you, them: f.them })),
    more: Math.max(0, r.fixes.length - 3),
    ok: r.rows.filter((row) => row.cells[0]?.tone !== "gap").length,
  };
}

function reviewsView(run: ReviewRun | null): PortalReviews | null {
  if (!run || run.status !== "done") return null;
  const r = reviewReport(run);
  const you = run.contenders.find((c) => c.you);
  if (!you || you.status !== "done") return null;
  const stars: PortalReviews["stars"] = [0, 0, 0, 0, 0];
  let sample = 0;
  for (const p of you.reviews ?? []) {
    if (p.s == null || p.s < 1 || p.s > 5) continue;
    stars[5 - Math.round(p.s)]++;
    sample++;
  }
  return { at: run.createdAt, rating: you.rating, total: you.total, in30: r.you.in30, replyRate: r.you.replyRate, stars, sample };
}

function citationsView(run: CitationRun | null): PortalCitations | null {
  if (!run || run.status !== "done") return null;
  const r = citationReport(run);
  if (!r.checked) return null;
  const fix = run.listings.filter((l) => verdictOf(l) === "fix");
  const add = run.listings.filter((l) => verdictOf(l) === "missing");
  const name = (dir: string) => DIRECTORY[dir]?.name ?? dir;
  const items = [
    ...fix.map((l) => ({ name: name(l.dir), kind: "fix" as const, fields: (["name", "address", "phone", "website"] as Field[]).filter((f) => l.fields?.[f].state === "wrong" || l.fields?.[f].state === "missing") })),
    ...add.map((l) => ({ name: name(l.dir), kind: "add" as const, fields: [] as Field[] })),
  ].slice(0, 4);
  return { at: run.createdAt, live: r.live, checked: r.checked, good: r.good, toFix: r.toFix, missing: r.missing, items };
}

function aiView(runs: AiRun[]): PortalAi | null {
  const scored = runs.filter((r) => r.metrics?.score != null);
  const run = scored[0];
  if (!run?.metrics) return null;
  const m = run.metrics;
  const before = scored[1]?.metrics?.score;
  return {
    at: run.createdAt,
    score: m.score!,
    change: before == null ? null : Math.round((m.score! - before) * 100),
    mentioned: m.mentioned,
    answered: m.answered,
    prompts: run.prompts.length,
    area: run.area,
    engines: m.byEngine.filter((e) => e.answered > 0).map((e) => ({ label: ENGINES[e.engine]?.label ?? e.engine, mentioned: e.mentioned, answered: e.answered })),
  };
}

/** Everything the portal page shows, and nothing it doesn't. */
export function buildPortal(input: PortalInput): PortalData {
  const { settings: s } = input;
  const on = s.sections;
  const rankOn = on.heatmaps || on.trend;

  // Same source as the newest scan, like the business link before it, so the numbers compare.
  const finished = input.scans.filter((x) => x.status !== "running").sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const like = finished[0];
  const scans = rankOn && like ? finished.filter((x) => sameVariant(x, like) && !s.hiddenKeywords.includes(x.keyword)) : [];
  const histories = keywordHistories(scans).sort((a, b) => a[0].keyword.localeCompare(b[0].keyword));

  let ends: number[] = [];
  let trend: (number | null)[] = [];
  if (on.trend && histories.length) {
    ends = weekEnds(Math.max(...histories.map((h) => Date.parse(h[h.length - 1].createdAt))));
    trend = weeklyTrend(histories, ends);
    const first = trend.findIndex((v) => v !== null);
    ends = ends.slice(first);
    trend = trend.slice(first);
  }

  const keywords: PortalKeyword[] = histories.map((h, ki) => {
    const shown = s.past ? h : h.slice(-1);
    const latest = scanMetrics(h[h.length - 1]).avgRank;
    const prev = h.length > 1 ? scanMetrics(h[h.length - 2]).avgRank : null;
    return {
      keyword: h[0].keyword,
      scans: on.heatmaps ? shown.map((x, si) => stripScan(toSummary(x), `k${ki}-${si}`)) : [],
      rivals: on.heatmaps && on.rivals ? shown.map((x) => rivalsOf(x)) : [],
      change: latest !== null && prev !== null ? prev - latest : null,
      weekly: on.trend ? keywordWeekly(h, ends) : [],
    };
  });

  const audit = on.audit ? auditView(input.audits) : null;
  const reviews = on.reviews ? reviewsView(input.reviews) : null;
  const citations = on.citations ? citationsView(input.citations) : null;
  const ai = on.ai ? aiView(input.ai) : null;
  const trendShown = trend.filter((v) => v !== null).length > 1;

  const now = input.now ?? Date.now();
  const names = new Set(keywords.map((k) => k.keyword));
  const next = input.schedules.filter((x) => x.active && names.has(x.keyword) && Date.parse(x.nextRunAt) > now).map((x) => x.nextRunAt).sort()[0] ?? null;
  const times = [...histories.map((h) => h[h.length - 1].createdAt), audit?.at, reviews?.at, citations?.at, ai?.at].filter((t): t is string => !!t).sort();

  const sections: Record<PortalSection, boolean> = {
    heatmaps: on.heatmaps && keywords.length > 0,
    trend: on.trend && trendShown,
    audit: !!audit,
    reviews: !!reviews,
    citations: !!citations,
    ai: !!ai,
    rivals: on.heatmaps && on.rivals && keywords.some((k) => k.rivals.some(Boolean)),
  };

  return {
    name: input.business.name,
    sections,
    past: s.past,
    pdf: s.pdf,
    updatedAt: times[times.length - 1] ?? null,
    nextAt: next,
    demo: scans.some((x) => x.provider === "mock"),
    keywords: sections.heatmaps || sections.trend ? keywords : [],
    weeks: sections.trend ? ends.map((t) => new Date(t).toISOString()) : [],
    trend: sections.trend ? trend : [],
    summary: rankOn && histories.length ? rankSummary(on.trend ? trend : [pooled(histories.map((h) => h[h.length - 1])).avgRank], keywords) : null,
    audit,
    reviews,
    citations,
    ai,
  };
}
