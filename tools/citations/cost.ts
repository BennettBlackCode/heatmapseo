import { directoriesFor, type Tier } from "./directories";
import type { CostLine } from "./types";

/**
 * DataForSEO prices, USD, read off real responses on 2026-12-01 (every
 * response carries the `cost` it was billed).
 *
 *   serp/google/organic/task_post   0.0006 per search, standard queue, 10 results.
 *                                   A search with an operator such as `site:` is
 *                                   billed 5×: 0.003. (Live is 0.002 / 0.01.)
 *   on_page/instant_pages           0.00015 per page, no JavaScript, up to 20 a call
 *   my_business_info/live           0.0054 per profile
 *
 * Collecting a queued task (task_get) is free.
 */
export const USD = {
  siteSearch: 0.003,
  search: 0.0006,
  page: 0.00015,
  profile: 0.0054,
} as const;

/** Results asked for by the name search. Billed per 10 (20 results came to $0.00105 on a real run). */
export const OPEN_DEPTH = 20;
export const openSearchUsd = USD.search * Math.ceil(OPEN_DEPTH / 10);

export interface Costed {
  category?: string | null;
  tier?: Tier;
  /** True when the run must look the phone and website up on Google first. */
  lookup?: boolean;
}

/** The most a check can cost, line by line: every directory found and every page read. The real charge is recorded as it runs. */
export function estimateLines(input: Costed): CostLine[] {
  const searched = directoriesFor(input.category, input.tier).filter((d) => d.check === "search").length;
  const lines: CostLine[] = [];
  if (input.lookup) lines.push({ label: "Google profile", calls: 1, usd: USD.profile });
  lines.push({ label: "Directory searches", calls: searched, usd: searched * USD.siteSearch });
  lines.push({ label: "Name search", calls: 1, usd: openSearchUsd });
  lines.push({ label: "Listing pages", calls: searched, usd: searched * USD.page });
  return lines.map((l) => ({ ...l, usd: +l.usd.toFixed(6) }));
}

export const estimateUsd = (input: Costed) => +estimateLines(input).reduce((s, l) => s + l.usd, 0).toFixed(4);
