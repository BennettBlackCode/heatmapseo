/**
 * A client's numbers, worked out from what the stores already hold: scans,
 * audits and AI checks are matched to the client by `business.id`.
 */
import { dailyTrend, keywordHistories, pooled } from "@/lib/geogrid/portfolio";
import { scanMetrics, type Metrics } from "@/tools/geogrid/grid";
import type { AiRun } from "@/tools/ai-visibility/types";
import type { AuditSummary } from "@/tools/gbp-audit/types";
import type { Business, Scan } from "@/tools/geogrid/types";
import type { Client } from "./types";

export interface KeywordTrack {
  keyword: string;
  /** Oldest first. */
  history: Scan[];
  latest: Scan;
  now: Metrics;
  before: Metrics | null;
  /** Average rank of each scan, oldest first (null = never found). */
  trend: (number | null)[];
}

export interface ClientPortfolio {
  keywords: KeywordTrack[];
  /** Average rank over the newest scan of every keyword. */
  avgRank: number | null;
  /** The same, one scan earlier, over the keywords that have an earlier scan. */
  avgRankBefore: number | null;
  avgRankNowComparable: number | null;
  /** Average rank per day that had scans, oldest first. */
  rankTrend: (number | null)[];
  /** Newest first. */
  runs: AiRun[];
  /** The newest check with a score, and the one before it. */
  ai: AiRun | null;
  aiBefore: AiRun | null;
  /** Newest first. */
  audits: AuditSummary[];
  /** The newest audit's score, and the one before it. */
  audit: AuditSummary | null;
  auditBefore: AuditSummary | null;
  scanCount: number;
  /** ISO time of the newest scan, check or audit. */
  lastAt: string | null;
}

export function clientPortfolio(businessId: string, scans: Scan[], runs: AiRun[], audits: AuditSummary[]): ClientPortfolio {
  const mine = scans.filter((s) => s.business.id === businessId);
  const keywords = keywordHistories(mine)
    .map((history): KeywordTrack => {
      const latest = history[history.length - 1];
      return { keyword: latest.keyword, history, latest, now: scanMetrics(latest), before: history.length > 1 ? scanMetrics(history[history.length - 2]) : null, trend: history.map((s) => scanMetrics(s).avgRank) };
    })
    .sort((a, b) => a.keyword.localeCompare(b.keyword));
  const withPast = keywords.filter((k) => k.history.length > 1);

  const myRuns = runs.filter((r) => r.business.id === businessId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const scored = myRuns.filter((r) => r.metrics?.score != null);
  const myAudits = audits.filter((a) => a.business.id === businessId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const times = [mine.map((s) => s.createdAt), myRuns.map((r) => r.createdAt), myAudits.map((a) => a.createdAt)].flat().sort();
  return {
    keywords,
    avgRank: keywords.length ? pooled(keywords.map((k) => k.latest)).avgRank : null,
    avgRankBefore: withPast.length ? pooled(withPast.map((k) => k.history[k.history.length - 2])).avgRank : null,
    avgRankNowComparable: withPast.length ? pooled(withPast.map((k) => k.latest)).avgRank : null,
    rankTrend: dailyTrend(mine).map((d) => d.m.avgRank),
    runs: myRuns,
    ai: scored[0] ?? null,
    aiBefore: scored[1] ?? null,
    audits: myAudits,
    audit: myAudits[0] ?? null,
    auditBefore: myAudits[1] ?? null,
    scanCount: mine.length,
    lastAt: times[times.length - 1] ?? null,
  };
}

/** Change in average rank since the scans before (positive = better, i.e. a lower rank). */
export const rankChange = (p: ClientPortfolio) => (p.avgRankBefore != null && p.avgRankNowComparable != null ? p.avgRankBefore - p.avgRankNowComparable : null);

/**
 * Businesses with scans, audits or checks that aren't clients yet, most
 * recently worked on first: one click to add.
 */
export function suggestedClients(clients: Client[], scans: Scan[], runs: AiRun[], audits: AuditSummary[]): { business: Business; lastAt: string }[] {
  const taken = new Set(clients.map((c) => c.id));
  const seen = new Map<string, { business: Business; lastAt: string }>();
  for (const item of [...scans, ...runs, ...audits]) {
    if (taken.has(item.business.id)) continue;
    const have = seen.get(item.business.id);
    if (!have || item.createdAt > have.lastAt) seen.set(item.business.id, { business: item.business, lastAt: item.createdAt });
  }
  return [...seen.values()].sort((a, b) => b.lastAt.localeCompare(a.lastAt));
}
