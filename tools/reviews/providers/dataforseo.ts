/**
 * DataForSEO Google Reviews for the Reviews tool. The request plumbing is the
 * GBP audit's (tools/gbp-audit/providers/dataforseo.ts): the same client, the
 * same listing targeting and status handling. Only the depth and the parsing
 * differ: the audit reads the 20 newest reviews, this reads enough to cover
 * months.
 *
 *   POST /v3/business_data/google/reviews/task_post   up to 100 tasks per POST,
 *        billed per 10 reviews returned: $0.00075 standard, $0.0015 priority
 *   GET  /v3/business_data/google/reviews/task_get/<id>   free
 *
 * A finished task's result carries the listing's title, rating
 * (value, votes_count), reviews_count, check_url and items[] with timestamp,
 * rating.value, review_text, profile_name, review_url, owner_answer and
 * owner_timestamp. Timestamps look like "2026-12-01 02:21:49 +00:00".
 */
import { dfsClient, inProgress, isNoResults, locate, PRIORITY_HIGH, reviewTarget, stamp } from "../../gbp-audit/providers/dataforseo";
import { RECENT_KEPT, type RecentReview, type ReviewPoint } from "../types";
import type { Collected, ReviewData, ReviewsProvider } from "./provider";

const secs = (v: unknown) => {
  const ms = stamp(v);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : NaN;
};

interface DfsReview {
  timestamp?: string;
  rating?: { value?: number | null } | null;
  review_text?: string | null;
  original_review_text?: string | null;
  profile_name?: string | null;
  review_url?: string | null;
  owner_answer?: string | null;
  owner_timestamp?: string | null;
}

/** A finished task's result → what a contender keeps. Exported for tests. */
export function reviewDataFrom(result: Record<string, unknown> | null, fallbackName: string, you: boolean): ReviewData {
  const items = ((result?.items as DfsReview[] | null) ?? []).filter((it) => Number.isFinite(secs(it.timestamp)));
  const points: (ReviewPoint & { src: DfsReview })[] = items.map((it) => {
    const t = secs(it.timestamp);
    const p: ReviewPoint & { src: DfsReview } = { t, s: it.rating?.value ?? null, src: it };
    if (it.owner_answer) {
      const r = secs(it.owner_timestamp);
      p.r = Number.isFinite(r) ? r : 0;
    }
    return p;
  });
  points.sort((a, b) => b.t - a.t);
  const rating = result?.rating as { value?: number | null; votes_count?: number | null } | null | undefined;
  const total = typeof result?.reviews_count === "number" ? result.reviews_count : (rating?.votes_count ?? null);
  const recent: RecentReview[] | undefined = you
    ? points.slice(0, RECENT_KEPT).map(({ src, ...p }) => ({ ...p, name: src.profile_name?.trim() || "Google user", text: (src.review_text ?? src.original_review_text ?? "").trim().slice(0, 600), url: src.review_url ?? undefined }))
    : undefined;
  return {
    name: (typeof result?.title === "string" && result.title) || fallbackName,
    rating: rating?.value ?? null,
    total,
    mapsUrl: typeof result?.check_url === "string" ? result.check_url : undefined,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    reviews: points.map(({ src, ...p }) => p),
    recent,
  };
}

export function createDataForSeoReviews(login: string, password: string): ReviewsProvider {
  const call = dfsClient(login, password);
  return {
    id: "dataforseo",

    async post(refs, depth, priority) {
      const posted = await call(
        "POST",
        "/business_data/google/reviews/task_post",
        refs.map((ref, i) => ({ ...reviewTarget(ref), ...locate(ref), language_code: "en", depth, sort_by: "newest", priority: priority === "fast" ? PRIORITY_HIGH : 1, tag: String(i) })),
      );
      return (posted.tasks ?? []).map((t, n) => {
        const i = t.data?.tag !== undefined ? Number(t.data.tag) : n;
        const cost = typeof t.cost === "number" ? t.cost : 0;
        return t.status_code === 20100 && t.id ? { i, taskId: t.id, cost } : { i, cost, error: t.status_message || `DataForSEO task status ${t.status_code}` };
      });
    },

    async collect(c): Promise<Collected> {
      if (!c.taskId) return { error: "The task was never queued" };
      const t = (await call("GET", `/business_data/google/reviews/task_get/${encodeURIComponent(c.taskId)}`)).tasks?.[0];
      if (!t || inProgress(t)) return { pending: true };
      if (t.status_code === 20000) return { data: reviewDataFrom(t.result?.[0] ?? null, c.ref.name, c.you) };
      if (isNoResults(t)) return { data: reviewDataFrom(null, c.ref.name, c.you) };
      return { error: t.status_message || `DataForSEO task status ${t.status_code}` };
    },
  };
}
