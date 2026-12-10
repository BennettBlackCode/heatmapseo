import type { BusinessRef, CompetitorSource } from "../gbp-audit/types";
import type { Business, ProviderId } from "../geogrid/types";

/**
 * fast      DataForSEO's priority queue: about a minute, twice the price
 * standard  the normal queue: half the price, can take up to 45 minutes
 */
export type Priority = "fast" | "standard";

/** Reviews read per business. Each 10 is billed, newest first. */
export const DEPTHS = [50, 100, 200] as const;
export const DEFAULT_DEPTH = 100;
export const MAX_COMPETITORS = 5;
export const DEFAULT_COMPETITORS = 3;
/** Newest reviews of the business itself kept with their text, for the reply list. */
export const RECENT_KEPT = 25;

export interface ReviewsInput {
  business: Business;
  competitors: BusinessRef[];
  depth?: number;
  priority?: Priority;
  competitorSource?: CompetitorSource;
  sourceKeyword?: string;
}

/**
 * One review, as small as it can be stored: every competitor's reviews are kept
 * so the numbers can be worked out again, but only the dates, stars and reply.
 *   t  when it was posted, epoch seconds
 *   s  stars, 1–5 (null when Google gave none)
 *   r  when the owner replied, epoch seconds; 0 = replied, time unknown; absent = no reply
 */
export interface ReviewPoint {
  t: number;
  s: number | null;
  r?: number;
}

/** One of the business's own newest reviews, with the text, for the reply list. */
export interface RecentReview extends ReviewPoint {
  name: string;
  text: string;
  url?: string;
}

export type ContenderStatus = "pending" | "queued" | "done" | "failed";

/** One business in a run: the one being measured (`you`) or a competitor. */
export interface Contender {
  ref: BusinessRef;
  you: boolean;
  status: ContenderStatus;
  taskId?: string;
  /** USD DataForSEO billed for this business's reviews. */
  cost?: number;
  error?: string;
  /** As Google shows it when the reviews were read. */
  name: string;
  rating: number | null;
  total: number | null;
  mapsUrl?: string;
  /** Newest first. */
  reviews?: ReviewPoint[];
  /** The business's own newest reviews, with text. Only on `you`. */
  recent?: RecentReview[];
}

export type RunStatus = "running" | "done" | "failed";

export interface ReviewRun {
  id: string;
  createdAt: string;
  provider: ProviderId;
  business: Business;
  depth: number;
  priority: Priority;
  competitorSource: CompetitorSource;
  sourceKeyword?: string;
  status: RunStatus;
  /** When the tasks were sent (ISO). Unset until then. */
  postedAt?: string;
  /** The business first, then the competitors. */
  contenders: Contender[];
  /** What was shown before the run: the most it can cost. */
  estimate: number;
  /** What DataForSEO billed. 0 on demo data. */
  cost: number;
  notes: string[];
  /** Set while a public share link is on. Kept beside the run, never inside its JSON. */
  shareToken?: string | null;
}

/** What lists are served: a card and the history strip. */
export interface RunSummary {
  id: string;
  createdAt: string;
  provider: ProviderId;
  business: Business;
  status: RunStatus;
  /** Reviews per month of the business. */
  velocity: number | null;
  /** Fastest competitor's reviews per month. */
  rivalVelocity: number | null;
  /** The business's place among everyone by velocity (1 = fastest). */
  place: number | null;
  businesses: number;
  done: number;
  cost: number;
}

export const clampDepth = (n: unknown) => {
  const v = Math.round(Number(n) || DEFAULT_DEPTH);
  return Math.min(500, Math.max(10, Math.ceil(v / 10) * 10));
};

export function isRunLike(v: unknown): v is ReviewRun {
  const r = v as Partial<ReviewRun> | null;
  return !!r && typeof r.id === "string" && typeof r.createdAt === "string" && !!r.business && Array.isArray(r.contenders);
}
