/**
 * The prospect report, worked out from the scans and the audit: a Local
 * Visibility score out of 100, the competitors that beat the business, and up
 * to four "next moves".
 *
 * Pure and deterministic (relative imports only), so the browser, the share page
 * and the tests all build the same report from the same data.
 *
 * Score: a weighted mean of up to four parts, each 0–1, built from numbers the
 * scans and audit measured. A part with no data is left out and the others are
 * re-weighted, so a report without an audit is still out of 100.
 *   Map pack     40  weighted visibility over every grid point of every keyword
 *   Top 3        20  share of grid points where the business is in the top 3
 *   Reputation   20  reviews and rating next to the three best-ranking competitors
 *   Profile      20  the GBP audit score
 */
import { buildReport } from "../gbp-audit/report";
import { competitorStats, computeMetrics, ranksOf, type Metrics } from "../geogrid/grid";
import type { Audit } from "../gbp-audit/types";
import type { Place, Scan } from "../geogrid/types";

export interface KeywordResult {
  keyword: string;
  scan: Scan;
  m: Metrics;
  /** The best-ranking listing that isn't the business, with its top-3 share. */
  leader: { name: string; solv: number } | null;
}

export interface CompetitorRow {
  key: string;
  name: string;
  rating: number | null;
  reviews: number | null;
  /** Mean of its average rank over the keywords (not found = depth + 1). */
  avgRank: number;
  solv: number;
  you: boolean;
}

export type MoveArea = "maps" | "coverage" | "reviews" | "rating" | "profile" | "hold";

export interface Move {
  key: string;
  area: MoveArea;
  title: string;
  /** Where the business stands. */
  you: string;
  /** What it is up against. */
  them: string | null;
  tip: string;
  impact: "High" | "Medium" | "Low";
  priority: number;
}

export interface ScorePart {
  key: "maps" | "top3" | "reputation" | "profile";
  label: string;
  /** 0–1. */
  value: number;
  weight: number;
}

export interface ProspectReport {
  /** Null until at least one grid point has come back. */
  score: number | null;
  verdict: "Strong" | "Fair" | "Weak" | "Poor" | null;
  parts: ScorePart[];
  /** Over every point of every keyword. */
  overall: Metrics;
  keywords: KeywordResult[];
  /** The business plus the best five competitors, best average rank first. */
  competitors: CompetitorRow[];
  moves: Move[];
  /** Points still on their way. */
  pending: number;
  total: number;
  auditScore: number | null;
  rivalAuditScore: number | null;
}

const WEIGHTS = { maps: 40, top3: 20, reputation: 20, profile: 20 } as const;
const norm = (s: string) => s.toLowerCase().replace(/&/g, " and ").replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
const placeKey = (p: Place) => p.placeId || (p.cid ? `cid:${p.cid}` : `n:${norm(p.name)}`);
const pct = (v: number) => `${Math.round(v * 100)}%`;
const int = (n: number) => Math.round(n).toLocaleString("en-US");
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

export const verdictOf = (score: number): NonNullable<ProspectReport["verdict"]> => (score >= 80 ? "Strong" : score >= 55 ? "Fair" : score >= 30 ? "Weak" : "Poor");

/** Every competitor over every scan: a listing missing from a scan counts as not found there. */
function pooledCompetitors(scans: Scan[]): CompetitorRow[] {
  const rows = new Map<string, { name: string; rating: number | null; reviews: number | null; rank: number; solv: number; seen: number; you: boolean }>();
  const usable = scans.filter((s) => s.places.length && s.points.some((p) => !p.error && p.ranked.length));
  for (const s of usable) {
    const seen = new Set<string>();
    for (const c of competitorStats(s)) {
      const place = s.places[c.idx];
      const you = c.idx === s.targetIdx;
      const key = you ? "you" : placeKey(place);
      if (seen.has(key)) continue;
      seen.add(key);
      const row = rows.get(key) ?? { name: you ? s.business.name : place.name, rating: null, reviews: null, rank: 0, solv: 0, seen: 0, you };
      row.rank += c.avgRank;
      row.solv += c.solv;
      row.seen++;
      if (place.rating != null) row.rating = place.rating;
      if (place.reviews != null) row.reviews = Math.max(row.reviews ?? 0, place.reviews);
      rows.set(key, row);
    }
  }
  const n = usable.length || 1;
  const notFoundAs = Math.max(21, ...usable.map((s) => s.depth + 1));
  return [...rows.entries()]
    .map(([key, r]) => ({ key, name: r.name, rating: r.rating, reviews: r.reviews, avgRank: (r.rank + (n - r.seen) * notFoundAs) / n, solv: r.solv / n, you: r.you }))
    .sort((a, b) => a.avgRank - b.avgRank);
}

const DIRS = [
  { name: "north", test: (dr: number, dc: number) => dr < 0 && Math.abs(dr) >= Math.abs(dc) },
  { name: "south", test: (dr: number, dc: number) => dr > 0 && Math.abs(dr) >= Math.abs(dc) },
  { name: "east", test: (dr: number, dc: number) => dc > 0 && Math.abs(dc) > Math.abs(dr) },
  { name: "west", test: (dr: number, dc: number) => dc < 0 && Math.abs(dc) > Math.abs(dr) },
];

/** The side of the grid where the business ranks worst, when it is clearly worse than the rest. */
function weakSide(scans: Scan[]): { dir: string; there: number; rest: number; notFoundAs: number } | null {
  const sums = DIRS.map(() => ({ sum: 0, n: 0 }));
  let all = 0;
  let allN = 0;
  let notFoundAs = 21;
  for (const s of scans) {
    notFoundAs = Math.max(notFoundAs, s.depth + 1);
    const half = (s.grid.size - 1) / 2;
    for (const [i, r] of ranksOf(s, s.targetIdx)) {
      const row = Math.floor(i / s.grid.size);
      const col = i % s.grid.size;
      const v = r ?? s.depth + 1;
      all += v;
      allN++;
      DIRS.forEach((d, k) => {
        if (d.test(row - half, col - half)) {
          sums[k].sum += v;
          sums[k].n++;
        }
      });
    }
  }
  if (allN < 9) return null;
  let worst = -1;
  let worstAvg = 0;
  sums.forEach((s, k) => {
    if (s.n && s.sum / s.n > worstAvg) {
      worstAvg = s.sum / s.n;
      worst = k;
    }
  });
  if (worst < 0) return null;
  const rest = (all - sums[worst].sum) / Math.max(1, allN - sums[worst].n);
  return worstAvg - rest >= 3 ? { dir: DIRS[worst].name, there: worstAvg, rest, notFoundAs } : null;
}

const rankText = (v: number, notFoundAs: number) => (v >= notFoundAs - 0.05 ? "Not found" : `#${v.toFixed(1)}`);

function buildMoves(keywords: KeywordResult[], competitors: CompetitorRow[], scans: Scan[], audit: Audit | null, overall: Metrics): Move[] {
  const moves: Move[] = [];
  const you = competitors.find((c) => c.you);
  const top3 = competitors.filter((c) => !c.you).slice(0, 3);

  // Map pack: the keyword with the smallest top-3 share.
  const weakest = keywords.filter((k) => k.m.n).sort((a, b) => a.m.solv - b.m.solv)[0];
  if (weakest && weakest.m.solv < 0.6) {
    moves.push({
      key: "maps",
      area: "maps",
      title: `Get into the top 3 for “${weakest.keyword}”`,
      you: `Top 3 on ${pct(weakest.m.solv)} of the map`,
      them: weakest.leader ? `${weakest.leader.name}: ${pct(weakest.leader.solv)}` : null,
      tip: `Across ${weakest.m.n} search points, the business shows in the map pack's top 3 at ${weakest.m.top3}. Categories, the services listed, on-page keywords and fresh reviews that mention "${weakest.keyword}" are what move this.`,
      impact: weakest.m.solv < 0.3 ? "High" : "Medium",
      priority: 60 + (1 - weakest.m.solv) * 40,
    });
  }

  // Coverage: one side of the area clearly worse than the rest.
  const side = weakSide(scans);
  if (side) {
    moves.push({
      key: "coverage",
      area: "coverage",
      title: `Win the ${side.dir} side of the area`,
      you: `${rankText(side.there, side.notFoundAs)} there`,
      them: `${rankText(side.rest, side.notFoundAs)} elsewhere`,
      tip: `Searches from the ${side.dir} of the grid rank the business well below the rest of the area. Location pages, local links and reviews from customers there, and service-area settings that include it, close the gap.`,
      impact: side.there - side.rest >= 8 ? "High" : "Medium",
      priority: 45 + Math.min(30, (side.there - side.rest) * 2),
    });
  }

  // Reviews: next to the three best-ranking competitors.
  const rivalReviews = top3.map((c) => c.reviews).filter((v): v is number => v != null);
  const theirReviews = rivalReviews.length ? rivalReviews.reduce((a, b) => a + b, 0) / rivalReviews.length : null;
  if (you && theirReviews != null && (you.reviews ?? 0) < theirReviews * 0.8) {
    const mine = you.reviews ?? 0;
    const ratio = theirReviews ? mine / theirReviews : 1;
    moves.push({
      key: "reviews",
      area: "reviews",
      title: "Close the review gap",
      you: `${int(mine)} reviews`,
      them: `Top 3 average ${int(theirReviews)}`,
      tip: `Review count is one of the strongest map-pack signals. The three listings ranking best here average ${int(theirReviews)} reviews; this business has ${int(mine)}. A steady ask after every job (a link or QR code) closes it faster than a one-off push.`,
      impact: ratio < 0.5 ? "High" : "Medium",
      priority: 40 + (1 - ratio) * 45,
    });
  }

  // Rating.
  const rivalRatings = top3.map((c) => c.rating).filter((v): v is number => v != null);
  const theirRating = rivalRatings.length ? rivalRatings.reduce((a, b) => a + b, 0) / rivalRatings.length : null;
  if (you?.rating != null && theirRating != null && you.rating < theirRating - 0.15) {
    moves.push({
      key: "rating",
      area: "rating",
      title: "Lift the star rating",
      you: `${you.rating.toFixed(1)} stars`,
      them: `Top 3 average ${theirRating.toFixed(1)}`,
      tip: `Searchers compare stars at a glance, and Google weighs them. Replying to every review and asking happy customers first is how the average climbs.`,
      impact: theirRating - you.rating >= 0.5 ? "High" : "Medium",
      priority: 42 + (theirRating - you.rating) * 30,
    });
  }

  // The audit's biggest fix.
  if (audit) {
    const built = buildReport(audit);
    const fix = built.fixes[0];
    if (fix) {
      const label = built.rows.find((r) => r.key === fix.key)?.label;
      moves.push({ key: `profile-${fix.key}`, area: "profile", title: fix.title, you: label ? `${label}: ${fix.you}` : fix.you, them: fix.them ? `Competitors: ${fix.them}` : null, tip: fix.tip, impact: fix.points >= 10 ? "High" : fix.points >= 4 ? "Medium" : "Low", priority: 35 + fix.points * 2 });
    }
  }

  if (!moves.length && overall.n) {
    moves.push({
      key: "hold",
      area: "hold",
      title: "Defend the top spot",
      you: `Top 3 on ${pct(overall.solv)} of the map`,
      them: top3[0] ? `${top3[0].name}: ${pct(top3[0].solv)}` : null,
      tip: "The business already leads this area. Keep reviews coming every month and re-scan regularly, so a competitor moving up is caught early.",
      impact: "Low",
      priority: 10,
    });
  }
  return moves.sort((a, b) => b.priority - a.priority).slice(0, 4);
}

function reputationPart(competitors: CompetitorRow[]): number | null {
  const you = competitors.find((c) => c.you);
  const top3 = competitors.filter((c) => !c.you).slice(0, 3);
  if (!you || !top3.length) return null;
  const reviews = top3.map((c) => c.reviews).filter((v): v is number => v != null);
  const ratings = top3.map((c) => c.rating).filter((v): v is number => v != null);
  const parts: [number, number][] = [];
  if (reviews.length) {
    const avg = reviews.reduce((a, b) => a + b, 0) / reviews.length;
    parts.push([avg > 0 ? clamp01((you.reviews ?? 0) / avg) : 1, 0.6]);
  }
  if (ratings.length && you.rating != null) {
    const avg = ratings.reduce((a, b) => a + b, 0) / ratings.length;
    parts.push([clamp01(1 - (avg - you.rating) / 1), 0.4]);
  } else if (ratings.length) parts.push([0, 0.4]);
  if (!parts.length) return null;
  const w = parts.reduce((s, [, x]) => s + x, 0);
  return parts.reduce((s, [v, x]) => s + v * x, 0) / w;
}

export function buildProspectReport(scans: Scan[], audit: Audit | null, keywords: string[] = scans.map((s) => s.keyword)): ProspectReport {
  const results: KeywordResult[] = keywords.flatMap((keyword) => {
    const scan = scans.find((s) => s.keyword === keyword);
    if (!scan) return [];
    const m = computeMetrics([...ranksOf(scan, scan.targetIdx).values()], scan.depth);
    const lead = competitorStats(scan).find((c) => c.idx !== scan.targetIdx);
    return [{ keyword, scan, m, leader: lead ? { name: scan.places[lead.idx].name, solv: lead.solv } : null }];
  });
  const used = results.map((r) => r.scan);
  const ranks: (number | null)[] = [];
  for (const s of used) ranks.push(...ranksOf(s, s.targetIdx).values());
  const overall = computeMetrics(ranks, Math.max(20, ...used.map((s) => s.depth)));
  const competitors = pooledCompetitors(used);
  const total = used.reduce((s, x) => s + x.total, 0);
  const pending = used.reduce((s, x) => s + Math.max(0, x.total - x.points.length), 0);

  const auditReport = audit ? buildReport(audit) : null;
  const parts: ScorePart[] = [];
  if (overall.n) {
    parts.push({ key: "maps", label: "Map pack", value: overall.visibility, weight: WEIGHTS.maps });
    parts.push({ key: "top3", label: "Top 3", value: overall.solv, weight: WEIGHTS.top3 });
  }
  const rep = reputationPart(competitors);
  if (rep != null) parts.push({ key: "reputation", label: "Reputation", value: rep, weight: WEIGHTS.reputation });
  if (auditReport) parts.push({ key: "profile", label: "Profile", value: auditReport.score / 100, weight: WEIGHTS.profile });

  const w = parts.reduce((s, p) => s + p.weight, 0);
  const score = overall.n && w ? Math.round((parts.reduce((s, p) => s + p.value * p.weight, 0) / w) * 100) : null;
  const shown = [...competitors.filter((c) => !c.you).slice(0, 5), ...competitors.filter((c) => c.you)].sort((a, b) => a.avgRank - b.avgRank);

  return {
    score,
    verdict: score == null ? null : verdictOf(score),
    parts,
    overall,
    keywords: results,
    competitors: shown,
    moves: overall.n ? buildMoves(results, competitors, used, audit, overall) : [],
    pending,
    total,
    auditScore: auditReport?.score ?? null,
    rivalAuditScore: auditReport?.rivalScore ?? null,
  };
}
