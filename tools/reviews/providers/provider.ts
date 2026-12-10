import type { BusinessRef } from "../../gbp-audit/types";
import type { ProviderId } from "../../geogrid/types";
import type { Contender, Priority } from "../types";

/** What a finished reviews task gives a contender. */
export type ReviewData = Pick<Contender, "name" | "rating" | "total" | "mapsUrl" | "reviews" | "recent">;

export interface PostedTask {
  /** Position in the refs sent. */
  i: number;
  taskId?: string;
  /** USD billed for posting it. */
  cost: number;
  error?: string;
}

export type Collected = { pending: true } | { error: string; cost?: number } | { data: ReviewData; cost?: number };

/**
 * Where reviews come from. Reviews sit in a queue at DataForSEO, so a run
 * posts every task once (billed then) and collects them later (free), as many
 * times as it takes.
 */
export interface ReviewsProvider {
  id: ProviderId;
  /** Queue one reviews task per listing in one request. Never retried: a retry is a second charge. */
  post(refs: BusinessRef[], depth: number, priority: Priority): Promise<PostedTask[]>;
  /** One task's answer, or `pending` while it is still queued. */
  collect(c: Contender, depth: number): Promise<Collected>;
}
