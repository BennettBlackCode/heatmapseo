/**
 * DataForSEO Business Data adapter for the GBP audit.
 *
 * Portions adapted from OpenSEO (https://github.com/every-app/open-seo),
 * Copyright (c) 2026 Ben Senescu, MIT License. See THIRD_PARTY_NOTICES.md.
 * (The request shapes, the live vs task_post/task_get split, treating "No
 * Search Results" as a billed empty answer, and never replaying a billed post.)
 *
 * Checked against the live API on 2026-12-01:
 *
 *   Profile       POST /v3/business_data/google/my_business_info/live
 *                 One task per call. keyword is a name, "place_id:…" or "cid:…".
 *                 Answer at tasks[0].result[0].items[0]; the Maps link (check_url)
 *                 sits on the result, not the item. ~10–20 s. $0.0054.
 *   Competitors   POST /v3/business_data/business_listings/search/live
 *                 categories take ids ("hvac_contractor"), location_coordinate is
 *                 "lat,lng,radius_km". $0.012 + $0.00036 per row.
 *   Reviews       POST /v3/business_data/google/reviews/task_post (queue only)
 *   Posts         POST /v3/business_data/google/my_business_updates/task_post (queue only)
 *                 Both: many tasks per POST, billed at the post, collected free
 *                 from …/task_get/<id>. At priority 2 they finish in ~5–30 s.
 *   Q&A           POST /v3/business_data/google/questions_and_answers/live
 *
 * Not returned by any of these: service areas, verification badge details, and
 * the products tab. `attributes` and `services` come back null for most
 * listings even when the profile has them, so null is treated as "unknown": the
 * report shows a dash and doesn't score it.
 */
import type { BusinessRef, CostLine, Profile } from "../types";
import type { AuditProvider } from "./provider";

export const DFS_API = "https://api.dataforseo.com/v3";
const TIMEOUT_MS = 60_000;
/** High priority: queued tasks settle in seconds instead of minutes, for about twice the price. */
export const PRIORITY_HIGH = 2;
const REVIEW_DEPTH = 20;
const POST_DEPTH = 10;
/**
 * Free task_get calls one audit may make. A Worker on the free plan gets 50
 * outgoing requests per invocation; the paid calls use up to 15 of them.
 */
const MAX_POLLS = 30;
/** How far round the business to look for competitors, in km. */
const NEARBY_KM = 15;

export interface DfsTask {
  id?: string;
  status_code?: number;
  status_message?: string;
  cost?: number;
  data?: { tag?: string };
  result?: (Record<string, unknown> | null)[] | null;
}
export interface DfsResponse {
  status_code?: number;
  status_message?: string;
  tasks?: DfsTask[];
}

interface DfsInfo {
  title?: string;
  description?: string | null;
  category?: string | null;
  additional_categories?: string[] | null;
  cid?: string | null;
  place_id?: string | null;
  address?: string | null;
  phone?: string | null;
  url?: string | null;
  domain?: string | null;
  book_online_url?: string | null;
  total_photos?: number | null;
  latitude?: number | null;
  longitude?: number | null;
  is_claimed?: boolean | null;
  attributes?: { available_attributes?: Record<string, string[] | null> | null } | null;
  rating?: { value?: number | null; votes_count?: number | null } | null;
  work_time?: { work_hours?: { timetable?: Record<string, { open?: { hour?: number; minute?: number }; close?: { hour?: number; minute?: number } }[] | null> | null } | null } | null;
  local_business_links?: { type?: string }[] | null;
  services?: unknown[] | null;
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
export const coord = (n: number) => +n.toFixed(7);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** "2026-12-01 02:21:49 +00:00" → ms. */
export const stamp = (s: unknown) => (typeof s === "string" ? Date.parse(s.replace(" ", "T").replace(" ", "")) : NaN);
export const isNoResults = (t: DfsTask) => t.status_code === 40102 || /no search results/i.test(t.status_message ?? "");
/** 20100 Task Created, 40601 Task Handed, 40602 Task in Queue. */
export const inProgress = (t: DfsTask) => t.status_code === 20100 || t.status_code === 40601 || t.status_code === 40602;

function hoursOf(item: DfsInfo): Profile["hours"] {
  const table = item.work_time?.work_hours?.timetable;
  if (!table) return null;
  const days = Object.values(table).filter((d) => d && d.length > 0);
  if (!days.length) return null;
  const allDay = days.every((d) => d!.length === 1 && d![0].open?.hour === 0 && d![0].close?.hour === 24);
  return { days: days.length, allDay };
}

function hostOf(url?: string | null) {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

/**
 * A signed-in DataForSEO caller: one request, the account-level status checked.
 * Shared with the Reviews tool (tools/reviews/providers/dataforseo.ts).
 */
export function dfsClient(login: string, password: string) {
  const auth = `Basic ${btoa(`${login}:${password}`)}`;
  return async function call(method: "GET" | "POST", path: string, body?: unknown): Promise<DfsResponse> {
    const res = await fetch(`${DFS_API}${path}`, {
      method,
      headers: { Authorization: auth, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status === 401) throw new Error("DataForSEO rejected the login. Check DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD.");
    if (!res.ok) throw new Error(`DataForSEO HTTP ${res.status}`);
    const json = (await res.json()) as DfsResponse;
    if (json.status_code !== 20000) throw new Error(json.status_message || `DataForSEO status ${json.status_code}`);
    return json;
  };
}

/** How to name a listing to the Google endpoints: by id when we have one. */
export const keywordOf = (ref: BusinessRef) => (ref.placeId ? `place_id:${ref.placeId}` : ref.cid ? `cid:${ref.cid}` : ref.name);
export const locate = (ref: BusinessRef) => (!ref.placeId && !ref.cid && ref.lat != null && ref.lng != null ? { location_coordinate: `${coord(ref.lat)},${coord(ref.lng)},20000` } : { location_code: 2840 });
/** The listing a reviews task reads: the CID is the most reliable, then the Place ID, then the name. */
export const reviewTarget = (ref: BusinessRef) => (ref.cid ? { cid: ref.cid } : ref.placeId ? { place_id: ref.placeId } : { keyword: ref.name });

export function profileFromInfo(item: DfsInfo, ref: BusinessRef, checkUrl?: string | null): Profile {
  const name = item.title ?? ref.name;
  const attrs = item.attributes?.available_attributes;
  return {
    key: item.place_id || (item.cid ? `cid:${item.cid}` : norm(name)),
    name,
    placeId: item.place_id ?? ref.placeId,
    cid: item.cid ?? ref.cid,
    mapsUrl: checkUrl ?? (item.cid ? `https://www.google.com/maps?cid=${item.cid}` : undefined),
    address: item.address?.trim() || null,
    lat: item.latitude ?? ref.lat,
    lng: item.longitude ?? ref.lng,
    category: item.category ?? null,
    categories: item.additional_categories ?? [],
    rating: item.rating?.value ?? null,
    reviews: item.rating?.votes_count ?? null,
    photos: item.total_photos ?? null,
    description: item.description?.trim() || null,
    hours: hoursOf(item),
    website: item.domain?.replace(/^www\./, "") || hostOf(item.url),
    phone: item.phone ?? null,
    booking: !!item.book_online_url || !!item.local_business_links?.some((l) => l.type === "reservation"),
    claimed: item.is_claimed ?? null,
    attributes: attrs ? Object.values(attrs).flatMap((v) => v ?? []) : null,
    services: Array.isArray(item.services) ? item.services.length : null,
  };
}

/** How fast reviews arrive and how many get a reply, from the newest `REVIEW_DEPTH`. */
export function recentFrom(result: Record<string, unknown> | null, at: number): NonNullable<Profile["recent"]> {
  const items = ((result?.items as Record<string, unknown>[] | null) ?? []).filter((it) => Number.isFinite(stamp(it.timestamp)));
  if (!items.length) return { perMonth: 0, replyRate: 0, sample: 0 };
  const now = Number.isFinite(stamp(result?.datetime)) ? stamp(result?.datetime) : at;
  const ages = items.map((it) => Math.max(0, (now - stamp(it.timestamp)) / 86_400_000));
  const in30 = ages.filter((d) => d <= 30).length;
  const oldest = Math.max(...ages);
  // A full page that's all inside the month means there are more we didn't fetch: scale by its span.
  const perMonth = in30 === items.length && items.length >= REVIEW_DEPTH ? (items.length / Math.max(0.5, oldest)) * 30 : in30;
  return { perMonth: +perMonth.toFixed(1), replyRate: items.filter((it) => !!it.owner_answer).length / items.length, sample: items.length };
}

export function postsFrom(result: Record<string, unknown> | null, at: number): NonNullable<Profile["posts"]> {
  const times = ((result?.items as Record<string, unknown>[] | null) ?? []).map((it) => stamp(it.timestamp)).filter(Number.isFinite);
  if (!times.length) return { last: null, in30: 0 };
  return { last: new Date(Math.max(...times)).toISOString(), in30: times.filter((t) => at - t <= 30 * 86_400_000).length };
}

export function createDataForSeoAuditProvider(login: string, password: string): AuditProvider {
  const ledger = new Map<string, CostLine>();
  let pollsLeft = MAX_POLLS;

  const bill = (label: string, task?: DfsTask) => {
    const line = ledger.get(label) ?? { label, calls: 0, usd: 0 };
    line.calls++;
    line.usd += typeof task?.cost === "number" ? task.cost : 0;
    ledger.set(label, line);
  };

  const call = dfsClient(login, password);

  /** One Live task. Returns its first result, or null for a (billed) empty answer. Never retried: a retry is a second charge. */
  async function live(path: string, task: Record<string, unknown>, label: string): Promise<Record<string, unknown> | null> {
    const task0 = (await call("POST", path, [task])).tasks?.[0];
    if (!task0) throw new Error("DataForSEO returned no task");
    bill(label, task0);
    if (isNoResults(task0)) return null;
    if (task0.status_code !== 20000) throw new Error(task0.status_message || `DataForSEO task status ${task0.status_code}`);
    return task0.result?.[0] ?? null;
  }

  /**
   * Queue one task per listing in a single POST, then collect them. Results line
   * up with `refs`; a task that fails or is still running when the polls run out
   * is left undefined.
   */
  async function queued<T>(endpoint: "reviews" | "my_business_updates", label: string, refs: BusinessRef[], task: (ref: BusinessRef) => Record<string, unknown>, parse: (result: Record<string, unknown> | null) => T): Promise<(T | undefined)[]> {
    const out: (T | undefined)[] = refs.map(() => undefined);
    const posted = await call(
      "POST",
      `/business_data/google/${endpoint}/task_post`,
      refs.map((ref, i) => ({ ...locate(ref), language_code: "en", priority: PRIORITY_HIGH, tag: String(i), ...task(ref) })),
    );
    let pending: { id: string; i: number }[] = [];
    (posted.tasks ?? []).forEach((t, n) => {
      bill(label, t);
      const i = t.data?.tag !== undefined ? Number(t.data.tag) : n;
      if (t.status_code === 20100 && t.id && i >= 0 && i < refs.length) pending.push({ id: t.id, i });
    });

    for (let round = 0; pending.length && round < 7; round++) {
      await sleep(round ? 5000 : 4000);
      if (pollsLeft < pending.length) break;
      pollsLeft -= pending.length;
      const done = await Promise.all(
        pending.map(async ({ id, i }) => {
          try {
            const t = (await call("GET", `/business_data/google/${endpoint}/task_get/${encodeURIComponent(id)}`)).tasks?.[0];
            if (!t || inProgress(t)) return false;
            if (t.status_code === 20000) out[i] = parse(t.result?.[0] ?? null);
            else if (isNoResults(t)) out[i] = parse(null);
            return true;
          } catch {
            return false;
          }
        }),
      );
      pending = pending.filter((_, n) => !done[n]);
    }
    return out;
  }

  return {
    id: "dataforseo",

    async profile(ref) {
      const result = await live("/business_data/google/my_business_info/live", { keyword: keywordOf(ref), ...locate(ref), language_code: "en" }, "Profiles");
      const item = (result?.items as DfsInfo[] | null | undefined)?.[0];
      if (!item) throw new Error(`Google has no profile for “${ref.name}”.`);
      return profileFromInfo(item, ref, result?.check_url as string | null | undefined);
    },

    async nearby(subject, limit) {
      if (!subject.category || subject.lat == null || subject.lng == null) return [];
      const result = await live(
        "/business_data/business_listings/search/live",
        {
          // Listing categories are ids: "HVAC contractor" → "hvac_contractor".
          categories: [subject.category.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "")],
          location_coordinate: `${coord(subject.lat)},${coord(subject.lng)},${NEARBY_KM}`,
          order_by: ["rating.votes_count,desc"],
          limit,
        },
        "Competitor search",
      );
      const items = (result?.items as (DfsInfo & { rating?: { value?: number | null; votes_count?: number | null } | null })[] | null | undefined) ?? [];
      return items
        .filter((it) => it.title)
        .map((it) => ({ name: it.title!, placeId: it.place_id ?? undefined, cid: it.cid ?? undefined, lat: it.latitude ?? undefined, lng: it.longitude ?? undefined, address: it.address ?? undefined, rating: it.rating?.value ?? undefined, reviews: it.rating?.votes_count ?? undefined }));
    },

    recent: (refs, at) => queued("reviews", "Newest reviews", refs, (ref) => ({ ...reviewTarget(ref), depth: REVIEW_DEPTH, sort_by: "newest" }), (r) => recentFrom(r, Date.parse(at))),

    posts: (refs, at) => queued("my_business_updates", "Posts", refs, (ref) => ({ keyword: keywordOf(ref), depth: POST_DEPTH }), (r) => postsFrom(r, Date.parse(at))),

    qa: (refs) =>
      Promise.all(
        refs.map(async (ref) => {
          try {
            const result = await live("/business_data/google/questions_and_answers/live", { keyword: keywordOf(ref), ...locate(ref), language_code: "en", depth: 20 }, "Q&A");
            const answered = (result?.items as unknown[] | null | undefined)?.length ?? 0;
            const open = (result?.items_without_answers as unknown[] | null | undefined)?.length ?? 0;
            return { total: answered + open, answered };
          } catch {
            return undefined;
          }
        }),
      ),

    costLines: () => [...ledger.values()].map((l) => ({ ...l, usd: +l.usd.toFixed(6) })),
  };
}
