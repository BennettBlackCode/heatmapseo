/**
 * Turns an audit's raw profiles into the report: a row per audit item (you vs
 * each competitor), a 0–100 score per business, and the fix list.
 *
 * Pure and deterministic, so it runs on the server (to store the score), in the
 * browser (to draw the report) and, later, behind an MCP tool. The report is
 * rebuilt from the stored profiles every time: improving the scoring improves
 * old audits too.
 *
 * Scoring: every item has a weight and grades a profile from 0 to 1. Counts
 * (reviews, photos, categories…) are graded against the competitors' average,
 * so the score answers "how does this profile stand next to the ones it has
 * to beat", not "is every box ticked". The score is the weighted mean × 100.
 */
import type { AddonId, Audit, AuditSummary, Profile } from "./types";

export type Tone = "best" | "gap" | "plain";

export interface Cell {
  text: string;
  /** Yes/no items: drawn as a tick or a cross. */
  flag?: boolean;
  tone: Tone;
  /** The full list behind a count (category names, attributes), for a tooltip. */
  more?: string[];
}

export interface Row {
  key: string;
  label: string;
  tip: string;
  /** Index 0 is the audited business; the rest follow `audit.competitors`. */
  cells: Cell[];
  /** The competitors' average (or what most of them have). Empty with no competitors. */
  avg: string;
}

export interface Fix {
  key: string;
  title: string;
  you: string;
  /** What the competitors have, when the item is compared against them. */
  them: string | null;
  tip: string;
  /** Score points this fix is worth. */
  points: number;
}

export interface Report {
  score: number;
  /** One per business, same order as a row's cells. */
  scores: number[];
  rivalScore: number | null;
  rows: Row[];
  fixes: Fix[];
}

interface Bench {
  /** Mean of the competitors' values. Null with no competitors (or none with a value). */
  avg: number | null;
  /** Audit time, ms. */
  at: number;
  rivals: Profile[];
}

interface Item {
  key: string;
  label: string;
  /** What it is and why it matters. Shown in the row's tooltip and under each fix. */
  tip: string;
  weight: number;
  addon?: AddonId;
  /** Highlight the best value in the row. */
  rank?: "high" | "low";
  flag?: boolean;
  /** A number to compare. null = nothing there, undefined = not looked up. */
  value(p: Profile, at: number): number | null | undefined;
  text(p: Profile, v: number | null): string;
  more?(p: Profile): string[] | undefined;
  /** 0–1, or null when the item doesn't apply to this profile. */
  grade(v: number | null, b: Bench, p: Profile): number | null;
  avgText?(avg: number, b: Bench): string;
  fix: string;
}

const DAY = 86_400_000;
const int = (n: number) => Math.round(n).toLocaleString("en-US");
/** 3.6 → "3.6", 4 → "4", 17.7 → "18", 1820.4 → "1,820". */
const num = (n: number) => (n >= 10 || Number.isInteger(+n.toFixed(1)) ? int(n) : n.toFixed(1));
const ratio = (v: number, target: number) => (target <= 0 ? 1 : Math.min(1, v / target));
const yesNo = (_p: Profile, v: number | null) => (v ? "Yes" : "No");
const shareText = (avg: number, b: Bench) => `${Math.round(avg * b.rivals.length)} of ${b.rivals.length}`;
export const ago = (days: number) => (days < 1 ? "Today" : days < 2 ? "1 day ago" : days < 60 ? `${Math.round(days)} days ago` : days < 730 ? `${Math.round(days / 30)} months ago` : `${Math.round(days / 365)} years ago`);

/** The primary category most competitors share, when at least two of them (or the only one) agree. */
function commonCategory(rivals: Profile[]): { name: string; count: number } | null {
  const counts = new Map<string, number>();
  for (const r of rivals) if (r.category) counts.set(r.category, (counts.get(r.category) ?? 0) + 1);
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  if (!top) return null;
  return top[1] >= Math.min(2, rivals.length) && top[1] * 2 >= rivals.length ? { name: top[0], count: top[1] } : null;
}

const ITEMS: Item[] = [
  {
    key: "claimed",
    label: "Claimed",
    tip: "Whether an owner has verified the profile. An unclaimed profile can't be edited, can't post and can't reply to reviews.",
    weight: 10,
    flag: true,
    value: (p) => (p.claimed == null ? undefined : +p.claimed),
    text: yesNo,
    grade: (v) => (v ? 1 : 0),
    avgText: shareText,
    fix: "Claim the profile",
  },
  {
    key: "category",
    label: "Primary category",
    tip: "The strongest profile signal for which searches a business appears in. If most competitors use a different one, check yours is the best fit.",
    weight: 9,
    value: (p) => (p.category ? 1 : null),
    text: (p) => p.category ?? "None",
    grade: (v, b, p) => {
      if (!v) return 0;
      const common = commonCategory(b.rivals);
      return common && common.name !== p.category ? 0.5 : 1;
    },
    fix: "Check the primary category",
  },
  {
    key: "categories",
    label: "Secondary categories",
    tip: "Extra categories let the profile appear for more kinds of search. Google allows up to nine.",
    weight: 7,
    rank: "high",
    value: (p) => p.categories.length,
    text: (_p, v) => String(v ?? 0),
    more: (p) => (p.categories.length ? p.categories : undefined),
    grade: (v, b) => ratio(v ?? 0, Math.min(9, Math.max(2, b.avg ?? 0))),
    fix: "Add secondary categories",
  },
  {
    key: "rating",
    label: "Rating",
    tip: "The average star rating. Searchers filter on it and Google uses it to rank.",
    weight: 9,
    rank: "high",
    value: (p) => p.rating,
    text: (_p, v) => (v == null ? "None" : v.toFixed(1)),
    grade: (v, b) => (v == null ? 0 : Math.max(0, Math.min(1, 1 - (Math.max(4.5, b.avg ?? 0) - v)))),
    avgText: (avg) => avg.toFixed(1),
    fix: "Raise the rating",
  },
  {
    key: "reviews",
    label: "Reviews",
    tip: "How many reviews the profile has. One of the clearest differences between listings that rank in the map pack and those that don't.",
    weight: 12,
    rank: "high",
    value: (p) => p.reviews ?? 0,
    text: (_p, v) => int(v ?? 0),
    grade: (v, b) => ratio(v ?? 0, Math.max(10, b.avg ?? 0)),
    fix: "Get more reviews",
  },
  {
    key: "velocity",
    label: "New reviews / month",
    tip: "How fast reviews are arriving, worked out from the dates of the 20 newest. A steady flow matters as much as the total.",
    weight: 8,
    addon: "reviews",
    rank: "high",
    value: (p) => p.recent?.perMonth,
    text: (_p, v) => num(v ?? 0),
    grade: (v, b) => ratio(v ?? 0, Math.max(2, b.avg ?? 0)),
    fix: "Ask for reviews more often",
  },
  {
    key: "replies",
    label: "Review replies",
    tip: "The share of the 20 newest reviews the owner has replied to.",
    weight: 5,
    addon: "reviews",
    rank: "high",
    value: (p) => (p.recent && p.recent.sample > 0 ? p.recent.replyRate : p.recent ? null : undefined),
    text: (_p, v) => (v == null ? "None" : `${Math.round(v * 100)}%`),
    grade: (v) => (v == null ? null : ratio(v, 0.8)),
    avgText: (avg) => `${Math.round(avg * 100)}%`,
    fix: "Reply to reviews",
  },
  {
    key: "photos",
    label: "Photos",
    tip: "Photos on the profile, from the owner and from customers. Profiles with more photos get more clicks and calls.",
    weight: 7,
    rank: "high",
    value: (p) => p.photos ?? 0,
    text: (_p, v) => int(v ?? 0),
    grade: (v, b) => ratio(v ?? 0, Math.max(10, b.avg ?? 0)),
    fix: "Add photos",
  },
  {
    key: "description",
    label: "Description",
    tip: "The business description, up to 750 characters. Aim for at least 250, with the services and the area covered.",
    weight: 5,
    value: (p) => p.description?.length ?? 0,
    text: (_p, v) => (v ? `${int(v)} chars` : "None"),
    grade: (v) => ratio(v ?? 0, 250),
    avgText: (avg) => `${int(avg)} chars`,
    fix: "Write a fuller description",
  },
  {
    key: "hours",
    label: "Hours",
    tip: "Opening hours. Google shows a business lower when it's closed, and hides the open status when no hours are set.",
    weight: 6,
    value: (p) => p.hours?.days ?? 0,
    text: (p, v) => (!v ? "Not set" : p.hours?.allDay && v === 7 ? "24/7" : `${v} days`),
    grade: (v) => (v ? 1 : 0),
    avgText: (_avg, b) => `${b.rivals.filter((r) => r.hours?.days).length} of ${b.rivals.length}`,
    fix: "Set opening hours",
  },
  {
    key: "website",
    label: "Website",
    tip: "The site linked from the profile. Google reads it to understand what the business does and where.",
    weight: 6,
    value: (p) => (p.website ? 1 : 0),
    text: (p) => p.website ?? "None",
    grade: (v) => (v ? 1 : 0),
    avgText: shareText,
    fix: "Add a website link",
  },
  {
    key: "phone",
    label: "Phone",
    tip: "A phone number on the profile, for the call button.",
    weight: 5,
    flag: true,
    value: (p) => (p.phone ? 1 : 0),
    text: yesNo,
    grade: (v) => (v ? 1 : 0),
    avgText: shareText,
    fix: "Add a phone number",
  },
  {
    key: "booking",
    label: "Booking link",
    tip: "A booking or appointment link, which adds a Book button to the profile.",
    weight: 3,
    flag: true,
    value: (p) => +p.booking,
    text: yesNo,
    grade: (v) => (v ? 1 : 0),
    avgText: shareText,
    fix: "Add a booking link",
  },
  {
    key: "attributes",
    label: "Attributes",
    tip: "The checkbox facts on a profile, such as “Online estimates” or “Women-owned”. Google matches them to searches.",
    weight: 4,
    rank: "high",
    // Null is "the provider didn't capture them", not "none set": leave it out rather than call it a gap.
    value: (p) => p.attributes?.length,
    text: (_p, v) => String(v ?? 0),
    more: (p) => (p.attributes?.length ? p.attributes : undefined),
    grade: (v, b) => ratio(v ?? 0, Math.max(3, b.avg ?? 0)),
    fix: "Fill in attributes",
  },
  {
    key: "services",
    label: "Services",
    tip: "Services listed on the profile. Each one is another phrase the profile can match.",
    weight: 3,
    rank: "high",
    value: (p) => p.services ?? undefined,
    text: (_p, v) => String(v ?? 0),
    grade: (v, b) => ratio(v ?? 0, Math.max(5, b.avg ?? 0)),
    fix: "List your services",
  },
  {
    key: "posts",
    label: "Last post",
    tip: "When the newest update was posted to the profile. Posting weekly shows Google and customers the business is active.",
    weight: 6,
    addon: "posts",
    rank: "low",
    // Whole days, so two profiles that posted on the same day tie.
    value: (p, at) => (p.posts ? (p.posts.last ? Math.max(0, Math.floor((at - Date.parse(p.posts.last)) / DAY)) : null) : undefined),
    text: (_p, v) => (v == null ? "None" : ago(v)),
    grade: (v) => (v == null ? 0 : v <= 7 ? 1 : Math.max(0, 1 - (v - 7) / 53)),
    avgText: (avg) => ago(avg),
    fix: "Post an update",
  },
  {
    key: "qa",
    label: "Questions answered",
    tip: "Questions people asked on the profile, and how many have an answer. Unanswered ones sit in public view.",
    weight: 3,
    addon: "qa",
    value: (p) => (p.qa ? (p.qa.total ? p.qa.answered / p.qa.total : null) : undefined),
    text: (p) => (p.qa?.total ? `${p.qa.answered} of ${p.qa.total}` : "None"),
    grade: (v) => (v == null ? null : v),
    avgText: (avg) => `${Math.round(avg * 100)}%`,
    fix: "Answer open questions",
  },
  {
    key: "address",
    label: "Address",
    tip: "Hidden means a service-area business: it travels to customers and shows no storefront. Google ranks it from its verified address all the same.",
    weight: 0,
    value: (p) => (p.address ? 1 : 0),
    text: (_p, v) => (v ? "Shown" : "Hidden"),
    grade: () => null,
    avgText: shareText,
    fix: "",
  },
];

/** Below this an item counts as a gap worth fixing. Keeps "4.8 vs 4.85" out of the list. */
const GAP = 0.9;

export function buildReport(audit: Pick<Audit, "subject" | "competitors" | "createdAt">): Report {
  const all = [audit.subject, ...audit.competitors];
  const rivals = audit.competitors;
  const at = Date.parse(audit.createdAt);
  const earned = all.map(() => 0);
  const possible = all.map(() => 0);
  const rows: Row[] = [];
  const fixes: Fix[] = [];

  for (const item of ITEMS) {
    const values = all.map((p) => item.value(p, at));
    if (values.every((v) => v === undefined)) continue;

    const rivalValues = values.slice(1).filter((v): v is number => typeof v === "number");
    const bench: Bench = { avg: rivalValues.length ? rivalValues.reduce((a, b) => a + b, 0) / rivalValues.length : null, at, rivals };
    const grades = all.map((p, i) => (values[i] === undefined ? null : item.grade(values[i] as number | null, bench, p)));
    grades.forEach((g, i) => {
      if (g === null || !item.weight) return;
      earned[i] += g * item.weight;
      possible[i] += item.weight;
    });

    // The best value in the row, unless everyone has the same.
    const known = values.filter((v): v is number => typeof v === "number");
    const best = item.rank && all.length > 1 && known.length > 1 && new Set(known).size > 1 ? (item.rank === "high" ? Math.max(...known) : Math.min(...known)) : null;

    const cells: Cell[] = all.map((p, i) => {
      const v = values[i];
      if (v === undefined) return { text: "–", tone: "plain" };
      const gap = i === 0 && item.weight > 0 && grades[0] !== null && grades[0] < GAP;
      return { text: item.text(p, v), flag: item.flag ? !!v : undefined, tone: best !== null && v === best ? "best" : gap ? "gap" : "plain", more: item.more?.(p) };
    });

    const common = item.key === "category" ? commonCategory(rivals) : null;
    const avg = !rivals.length ? "" : item.key === "category" ? (common ? (common.count === rivals.length ? common.name : `${common.name} ×${common.count}`) : "Mixed") : bench.avg === null ? "–" : item.avgText ? item.avgText(bench.avg, bench) : num(bench.avg);
    rows.push({ key: item.key, label: item.label, tip: item.tip, cells, avg });

    const g = grades[0];
    if (item.weight > 0 && g !== null && g < GAP) {
      const you = cells[0].text;
      const them = avg && avg !== "–" && avg !== "Mixed" ? avg : null;
      const versus = !them ? "" : item.key === "category" ? `Most competitors use ${common?.name}; yours is ${you}. ` : item.flag || item.key === "website" || item.key === "hours" ? `${them} competitors have it. ` : `Competitors average ${them}, you have ${you.toLowerCase()}. `;
      fixes.push({ key: item.key, title: item.fix, you, them, tip: versus + item.tip, points: (1 - g) * item.weight });
    }
  }

  const scores = all.map((_, i) => (possible[i] ? Math.round((earned[i] / possible[i]) * 100) : 0));
  const total = possible[0] || 1;
  fixes.sort((a, b) => b.points - a.points);
  for (const f of fixes) f.points = Math.round((f.points / total) * 100);
  const rivalScores = scores.slice(1);
  return { score: scores[0], scores, rivalScore: rivalScores.length ? Math.round(rivalScores.reduce((a, b) => a + b, 0) / rivalScores.length) : null, rows, fixes };
}

export function toSummary(audit: Audit): AuditSummary {
  const r = buildReport(audit);
  return { id: audit.id, createdAt: audit.createdAt, provider: audit.provider, business: audit.business, score: r.score, rivalScore: r.rivalScore, fixes: r.fixes.length, competitors: audit.competitors.length, cost: audit.cost };
}

/** Good, middling or poor: drives the score's colour. */
export const scoreTone = (score: number) => (score >= 80 ? "good" : score >= 55 ? "warn" : "bad");
/** The CSS colour token for each tone: the heatmap's own green, orange and red. */
export const TONE_TOKEN = { good: "--rank-s1", warn: "--rank-s5", bad: "--rank-s7" } as const;
