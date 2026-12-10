/**
 * One row per client for the health table and the portfolio map: the numbers an
 * agency scans down a list for, plus a flag for what needs attention.
 *
 * Pure (relative imports only): the browser and the tests share it.
 */
import { computeMetrics, ranksOf } from "../../tools/geogrid/grid";
import type { ScanSchedule } from "../../tools/geogrid/types";
import type { ClientPortfolio } from "./portfolio";
import type { Client } from "./types";

export type HealthStatus = "improving" | "dropping" | "stale" | "steady" | "new";

export interface HealthRow {
  client: Client;
  keywords: number;
  avgRank: number | null;
  /** Positive = better (a lower rank than the scans before). */
  rankChange: number | null;
  /** Share of grid points in the top 3 over the newest scan of every keyword, 0–1. */
  top3: number | null;
  /** 0–1. */
  ai: number | null;
  gbp: number | null;
  lastScanAt: string | null;
  nextRunAt: string | null;
  status: HealthStatus;
}

/** No scan in this long and the numbers are old news. */
export const STALE_DAYS = 30;
/** Average-rank moves smaller than this are noise. */
const MOVE = 0.5;

export function healthRow(client: Client, p: ClientPortfolio, schedules: ScanSchedule[], now = Date.now()): HealthRow {
  const latest = p.keywords.map((k) => k.latest);
  const ranks: (number | null)[] = [];
  for (const s of latest) ranks.push(...ranksOf(s, s.targetIdx).values());
  const pooled = ranks.length ? computeMetrics(ranks, Math.max(20, ...latest.map((s) => s.depth))) : null;
  const lastScanAt = latest.map((s) => s.createdAt).sort().pop() ?? null;
  const next = schedules
    .filter((s) => s.businessId === client.id && s.active)
    .map((s) => s.nextRunAt)
    .sort()[0];
  const rankChange = p.avgRankBefore != null && p.avgRankNowComparable != null ? p.avgRankBefore - p.avgRankNowComparable : null;
  const aiChange = p.ai?.metrics?.score != null && p.aiBefore?.metrics?.score != null ? (p.ai.metrics.score - p.aiBefore.metrics.score) * 100 : null;
  const gbpChange = p.audit && p.auditBefore ? p.audit.score - p.auditBefore.score : null;

  const stale = !lastScanAt || now - Date.parse(lastScanAt) > STALE_DAYS * 86_400_000;
  let status: HealthStatus;
  if (!lastScanAt && !p.ai && !p.audit) status = "new";
  else if (rankChange != null && rankChange <= -MOVE) status = "dropping";
  else if (stale && !next) status = "stale";
  else if ((rankChange != null && rankChange >= MOVE) || (rankChange == null && ((aiChange ?? 0) >= 5 || (gbpChange ?? 0) >= 5))) status = "improving";
  else if (rankChange == null && ((aiChange ?? 0) <= -5 || (gbpChange ?? 0) <= -5)) status = "dropping";
  else status = "steady";

  return {
    client,
    keywords: p.keywords.length,
    avgRank: p.avgRank,
    rankChange,
    top3: pooled ? pooled.solv : null,
    ai: p.ai?.metrics?.score ?? null,
    gbp: p.audit?.score ?? null,
    lastScanAt,
    nextRunAt: next ?? null,
    status,
  };
}

export type SortKey = "name" | "keywords" | "avgRank" | "top3" | "ai" | "gbp" | "lastScanAt" | "nextRunAt" | "status";

const STATUS_ORDER: Record<HealthStatus, number> = { dropping: 0, stale: 1, improving: 2, steady: 3, new: 4 };

/** Sort rows; empty values always go last, whichever way. Average rank sorts best (lowest) first when ascending. */
export function sortRows(rows: HealthRow[], key: SortKey, dir: "asc" | "desc"): HealthRow[] {
  const val = (r: HealthRow): string | number | null => {
    switch (key) {
      case "name":
        return r.client.business.name.toLowerCase();
      case "status":
        return STATUS_ORDER[r.status];
      default:
        return r[key];
    }
  };
  const sign = dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = val(a);
    const y = val(b);
    if (x == null && y == null) return a.client.business.name.localeCompare(b.client.business.name);
    if (x == null) return 1;
    if (y == null) return -1;
    const c = typeof x === "string" ? x.localeCompare(String(y)) : x - (y as number);
    return c ? c * sign : a.client.business.name.localeCompare(b.client.business.name);
  });
}

/** The colour band a client's average rank falls in, for the map and its legend. */
export type RankBand = "top3" | "top10" | "top20" | "far" | "none";
export const bandOf = (avgRank: number | null): RankBand => (avgRank == null ? "none" : avgRank <= 3 ? "top3" : avgRank <= 10 ? "top10" : avgRank <= 20 ? "top20" : "far");
