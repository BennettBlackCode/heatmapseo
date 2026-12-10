import type { CostLine } from "../gbp-audit/types";
import { clampDepth, DEFAULT_DEPTH, type Priority } from "./types";

/**
 * DataForSEO Google Reviews, USD per 10 reviews returned (pricing page,
 * 2026-12-01; the GBP audit measured $0.003 for 20 at priority). Billed in
 * blocks of 10, so a listing with fewer reviews than the depth costs less.
 * Collecting a finished task is free.
 */
export const USD_PER_10: Record<Priority, number> = { fast: 0.0015, standard: 0.00075 };

/** Business Data listing search, for "Find nearby" competitors: per search + per row. */
export const NEARBY_USD = { search: 0.012, row: 0.00036, profile: 0.0054 } as const;
export const NEARBY_ROWS = 10;

/** Most a nearby search can cost: a profile call when the category is unknown, then the search. */
export const nearbyUsd = (needsProfile: boolean) => +((needsProfile ? NEARBY_USD.profile : 0) + NEARBY_USD.search + NEARBY_ROWS * NEARBY_USD.row).toFixed(4);

/** Reviews billed for one listing: the depth, or fewer when the listing is known to have fewer. */
export function billedReviews(depth: number, known?: number | null) {
  const d = clampDepth(depth);
  const n = known != null && known >= 0 ? Math.min(d, known) : d;
  return Math.max(10, Math.ceil(n / 10) * 10);
}

type Costed = { depth?: number; priority?: Priority; items: { name: string; reviews?: number | null }[] };

/** The most a run can cost, one line per business (calls = reviews billed). The real charge is recorded as tasks are sent. */
export function estimateLines({ depth = DEFAULT_DEPTH, priority = "fast", items }: Costed): CostLine[] {
  const per = USD_PER_10[priority] / 10;
  return items.map((it) => {
    const n = billedReviews(depth, it.reviews);
    return { label: it.name, calls: n, usd: +(n * per).toFixed(6) };
  });
}

export const estimateUsd = (input: Costed) => +estimateLines(input).reduce((s, l) => s + l.usd, 0).toFixed(4);
