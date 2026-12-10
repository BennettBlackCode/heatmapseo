/**
 * Numbers for the Overview, worked out from stored scans.
 *
 * Pure (relative imports only): the browser and the tests share it.
 */
import { computeMetrics, ranksOf, scanMetrics, type Metrics } from "../../tools/geogrid/grid";
import { sameVariant, sourceOf } from "../../tools/geogrid/scan";
import type { Business, Scan } from "../../tools/geogrid/types";

/** Scans with at least one answered point, i.e. something to count. */
const usable = (s: Scan) => s.points.some((p) => !p.error);

const groupKey = (s: Scan) => `${s.business.id}|${s.keyword}`;

/** For every business + keyword: its scans, oldest first. */
export function keywordHistories(scans: Scan[]): Scan[][] {
  const groups = new Map<string, Scan[]>();
  for (const s of scans) {
    if (!usable(s)) continue;
    const g = groups.get(groupKey(s));
    if (g) g.push(s);
    else groups.set(groupKey(s), [s]);
  }
  return [...groups.values()].map((g) => g.sort((a, b) => a.createdAt.localeCompare(b.createdAt)));
}

/**
 * The scan a history's newest one is measured against: the one before it that
 * read the same source and device. Maps and Local Pack rank differently, so a
 * Maps scan is never compared with a Local Pack one.
 */
export function previousOf(history: Scan[]): Scan | null {
  const newest = history[history.length - 1];
  for (let i = history.length - 2; i >= 0; i--) if (sameVariant(history[i], newest)) return history[i];
  return null;
}

/** Histories that have a scan to compare against, as [before, now] pairs. */
function comparable(histories: Scan[][]): [Scan, Scan][] {
  const out: [Scan, Scan][] = [];
  for (const h of histories) {
    const before = previousOf(h);
    if (before) out.push([before, h[h.length - 1]]);
  }
  return out;
}

/** One set of metrics over the points of several scans (each point counts once). */
export function pooled(scans: Scan[]): Metrics {
  const ranks: (number | null)[] = [];
  for (const s of scans) ranks.push(...ranksOf(s, s.targetIdx).values());
  return computeMetrics(ranks, Math.max(20, ...scans.map((s) => s.depth)));
}

/** Top-3 share per calendar day that had scans, oldest first. */
export function dailyTrend(scans: Scan[]): { day: string; at: string; m: Metrics; scans: number }[] {
  const days = new Map<string, Scan[]>();
  for (const s of scans) {
    if (!usable(s)) continue;
    const d = new Date(s.createdAt);
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const list = days.get(day);
    if (list) list.push(s);
    else days.set(day, [s]);
  }
  return [...days.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, list]) => ({ day, at: list[0].createdAt, m: pooled(list), scans: list.length }));
}

export interface LocationSummary {
  business: Business;
  /** Newest scan of each keyword, newest first. */
  latest: Scan[];
  now: Metrics;
  /** The same keywords one scan earlier, when there is history. */
  before: Metrics | null;
  /** `now`, restricted to the keywords `before` covers. */
  nowComparable: Metrics | null;
  scanCount: number;
  /** Top-3 share (0–1) on each day this business was scanned, oldest first. */
  solvTrend: number[];
}

/** Every business that has been scanned, most recently scanned first. */
export function locations(scans: Scan[]): LocationSummary[] {
  const byBusiness = new Map<string, Scan[][]>();
  for (const history of keywordHistories(scans)) {
    const id = history[0].business.id;
    const list = byBusiness.get(id);
    if (list) list.push(history);
    else byBusiness.set(id, [history]);
  }
  return [...byBusiness.values()]
    .map((histories) => {
      const latest = histories.map((h) => h[h.length - 1]).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const pairs = comparable(histories);
      return {
        business: latest[0].business,
        latest,
        now: pooled(latest),
        // Compare like with like: only keywords that have an earlier scan.
        before: pairs.length ? pooled(pairs.map(([before]) => before)) : null,
        nowComparable: pairs.length ? pooled(pairs.map(([, now]) => now)) : null,
        scanCount: histories.reduce((n, h) => n + h.length, 0),
        solvTrend: dailyTrend(histories.flat()).map((d) => d.m.solv),
      };
    })
    .sort((a, b) => b.latest[0].createdAt.localeCompare(a.latest[0].createdAt));
}

/** Top-3 share moves smaller than this (percentage points) are noise. */
export const MOVE_PTS = 2;
/** Average-rank moves smaller than this are noise. */
const MOVE_RANK = 0.5;

export type Direction = "improving" | "dropping" | "steady";
/** Which way a change in top-3 share (percentage points) points. */
export const directionOf = (pts: number | null): Direction | null => (pts === null ? null : pts >= MOVE_PTS ? "improving" : pts <= -MOVE_PTS ? "dropping" : "steady");

export interface Mover {
  /** The keyword's newest finished scan, and the comparable one before it. */
  now: Scan;
  before: Scan;
  m: Metrics;
  mBefore: Metrics;
  /** Change in top-3 share, in whole percentage points. */
  top3Change: number;
  /** Change in average rank. Positive = better (a lower rank). */
  rankChange: number;
  direction: "improving" | "dropping";
}

/**
 * The keywords that moved most since their previous comparable scan: the
 * biggest drops first, then the biggest gains. A keyword scanned on Maps and on
 * the Local Pack counts once for each.
 */
export function movers(scans: Scan[], max = 6): Mover[] {
  const groups = new Map<string, Scan[]>();
  for (const s of scans) {
    // A scan still running has only some of its points: not a fair comparison yet.
    if (!usable(s) || s.status === "running") continue;
    const key = `${groupKey(s)}|${sourceOf(s)}`;
    const g = groups.get(key);
    if (g) g.push(s);
    else groups.set(key, [s]);
  }
  const moved: Mover[] = [];
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    g.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const now = g[g.length - 1];
    const before = g[g.length - 2];
    const m = scanMetrics(now);
    const mBefore = scanMetrics(before);
    const top3Change = Math.round((m.solv - mBefore.solv) * 100);
    const rankChange = (mBefore.avgRank ?? 0) - (m.avgRank ?? 0);
    const byShare = Math.abs(top3Change) >= MOVE_PTS;
    if (!byShare && Math.abs(rankChange) < MOVE_RANK) continue;
    moved.push({ now, before, m, mBefore, top3Change, rankChange, direction: (byShare ? top3Change : rankChange) > 0 ? "improving" : "dropping" });
  }
  const drops = moved.filter((x) => x.direction === "dropping").sort((a, b) => a.top3Change - b.top3Change || a.rankChange - b.rankChange);
  const gains = moved.filter((x) => x.direction === "improving").sort((a, b) => b.top3Change - a.top3Change || b.rankChange - a.rankChange);
  // Half the rows each; when one side is short the other takes its rows.
  const half = Math.ceil(max / 2);
  const nDrops = Math.min(drops.length, Math.max(half, max - gains.length));
  return [...drops.slice(0, nDrops), ...gains.slice(0, max - nDrops)];
}

/** Real DataForSEO spend for scans started this calendar month. */
export function spendThisMonth(scans: Scan[], now = new Date()) {
  const mine = scans.filter((s) => {
    const d = new Date(s.createdAt);
    return s.provider === "dataforseo" && d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
  });
  return { usd: mine.reduce((sum, s) => sum + (s.cost || 0), 0), scans: mine.length, estimated: mine.some((s) => s.costSource !== "actual" && s.cost > 0) };
}

/* ───────────── Overview v2 ───────────── */

/** Average-rank change (now minus before) that counts as a move. Positive = worse (a higher rank number). */
export const RANK_MOVE = 0.5;
export type Way = "up" | "down" | "flat";
/** "up" = better (rank number fell), "down" = worse. */
export const wayOf = (d: number | null): Way => (d === null ? "flat" : d <= -RANK_MOVE ? "up" : d >= RANK_MOVE ? "down" : "flat");

export interface RecentScan {
  scan: Scan;
  m: Metrics;
  /** Avg rank now minus avg rank on the keyword's previous comparable scan. Null on a first scan or while running. */
  d: number | null;
  /** Avg rank on that previous scan. */
  before: number | null;
}

/** The newest scan of every keyword (per source), running ones first, then newest. */
export function recentScans(scans: Scan[]): RecentScan[] {
  const groups = new Map<string, Scan[]>();
  for (const s of scans) {
    if (s.status !== "running" && !usable(s)) continue;
    const key = `${groupKey(s)}|${sourceOf(s)}`;
    const g = groups.get(key);
    if (g) g.push(s);
    else groups.set(key, [s]);
  }
  const out: RecentScan[] = [];
  for (const g of groups.values()) {
    g.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const scan = g[g.length - 1];
    const m = scanMetrics(scan);
    const prev = [...g.slice(0, -1)].reverse().find((s) => s.status !== "running" && usable(s));
    const pm = prev ? scanMetrics(prev) : null;
    const d = scan.status !== "running" && pm?.avgRank != null && m.avgRank != null ? m.avgRank - pm.avgRank : null;
    out.push({ scan, m, d, before: pm?.avgRank ?? null });
  }
  const live = (r: RecentScan) => (r.scan.status === "running" ? 1 : 0);
  return out.sort((a, b) => live(b) - live(a) || b.scan.createdAt.localeCompare(a.scan.createdAt));
}

export interface ClientRow {
  businessId: string;
  /** Newest finished scan of each keyword, newest first. */
  latest: Scan[];
  keywords: number;
  /** Grid points by rank over those scans: 1–3, 4–10, 11–20 (and deeper), not found. */
  mix: [number, number, number, number];
  top3: number;
  avgRank: number | null;
  /** Avg rank change on the keywords that have an earlier scan. Positive = worse. */
  d: number | null;
  /** The keyword that moved most, when one moved enough to count. */
  move: { keyword: string; d: number; now: number } | null;
  /** Pooled avg rank per week, oldest first, weeks with scans only (up to 8). */
  weeks: number[];
  lastAt: string | null;
}

const WEEK = 7 * 24 * 3600 * 1000;

/** One row per business, for the Overview's client table: the ones that dropped most first. */
export function clientRows(businessIds: string[], scans: Scan[], now = Date.now()): ClientRow[] {
  const recent = recentScans(scans);
  return businessIds
    .map((id): ClientRow => {
      const mine = recent.filter((r) => r.scan.business.id === id && r.scan.status !== "running");
      const latest = mine.map((r) => r.scan);
      const m = latest.length ? pooled(latest) : null;
      const bucket = (k: string) => m?.buckets.filter((b) => (k === "low" ? b.key === "top20" || b.key === "deep" : b.key === k)).reduce((n, b) => n + b.count, 0) ?? 0;
      const moved = mine.filter((r) => r.d !== null);
      const d = moved.length ? moved.reduce((s, r) => s + r.d!, 0) / moved.length : null;
      const big = [...moved].sort((a, b) => Math.abs(b.d!) - Math.abs(a.d!))[0];
      const all = scans.filter((s) => s.business.id === id && s.status !== "running" && usable(s));
      const weeks: number[] = [];
      for (let w = 7; w >= 0; w--) {
        const from = now - (w + 1) * WEEK;
        const to = now - w * WEEK;
        const inWeek = all.filter((s) => {
          const t = Date.parse(s.createdAt);
          return t > from && t <= to;
        });
        const avg = inWeek.length ? pooled(inWeek).avgRank : null;
        if (avg !== null) weeks.push(avg);
      }
      return {
        businessId: id,
        latest,
        keywords: latest.length,
        mix: [bucket("top3"), bucket("top10"), bucket("low"), bucket("none")],
        top3: m?.solv ?? 0,
        avgRank: m?.avgRank ?? null,
        d,
        move: big && wayOf(big.d) !== "flat" ? { keyword: big.scan.keyword, d: big.d!, now: big.m.avgRank! } : null,
        weeks,
        lastAt: latest[0]?.createdAt ?? null,
      };
    })
    .sort((a, b) => (b.d ?? -Infinity) - (a.d ?? -Infinity));
}
