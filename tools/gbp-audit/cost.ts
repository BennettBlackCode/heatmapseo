import { ADDONS, DEFAULT_COMPETITORS, type AddonId, type CostLine, type GbpAuditInput } from "./types";

/**
 * DataForSEO Business Data prices, USD, read off real responses on 2026-12-01
 * (every response carries the `cost` it was billed).
 *
 *   my_business_info/live            0.0054 per profile
 *   business_listings/search/live    0.012 per search + 0.00036 per row returned
 *   reviews/task_post                0.003 for the 20 newest, high priority
 *   my_business_updates/task_post    0.0045 for the 10 newest, high priority
 *   questions_and_answers/live       0.0054 per 20 questions
 *
 * Collecting a queued task (task_get) is free.
 */
export const USD = {
  profile: 0.0054,
  search: 0.012,
  searchRow: 0.00036,
  reviews: 0.003,
  posts: 0.0045,
  qa: 0.0054,
} as const;

/** Rows asked for when finding competitors: a few spare, because the business itself is usually in there. */
export const searchLimit = (competitors: number) => competitors + 3;

export const ADDON_LABEL: Record<AddonId, string> = { reviews: "Newest reviews", posts: "Posts", qa: "Q&A" };

type Costed = Pick<GbpAuditInput, "competitors" | "competitorCount" | "addons">;

/** The most this audit can cost, line by line. The real charge is recorded after the run. */
export function estimateLines(input: Costed): CostLine[] {
  const n = input.competitors?.length ?? input.competitorCount ?? DEFAULT_COMPETITORS;
  const all = n + 1;
  const lines: CostLine[] = [{ label: "Profiles", calls: all, usd: all * USD.profile }];
  if (!input.competitors) lines.push({ label: "Competitor search", calls: 1, usd: USD.search + searchLimit(n) * USD.searchRow });
  for (const a of input.addons ?? ADDONS) lines.push({ label: ADDON_LABEL[a], calls: all, usd: all * USD[a] });
  return lines;
}

export const estimateUsd = (input: Costed) => +estimateLines(input).reduce((s, l) => s + l.usd, 0).toFixed(4);
