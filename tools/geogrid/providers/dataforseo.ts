/**
 * DataForSEO adapter.
 *
 * Written from the public docs (2026-11-30). Live and queued Maps SERPs have
 * since been run against the real API; the Business Info lookup has not.
 *
 *   Ranks:    POST /v3/serp/google/maps/live/advanced           (source "maps")
 *             POST /v3/serp/google/local_finder/live/advanced   (source "pack")
 *             docs.dataforseo.com/v3/serp/google/maps/live/advanced
 *             docs.dataforseo.com/v3/serp/google/local_finder/live/advanced
 *   Queued:   task_post / tasks_ready / task_get, for scheduled scans. See
 *             createDataForSeoQueue at the bottom of this file.
 *   Lookup:   POST /v3/business_data/google/my_business_info/live  (Place ID / CID)
 *
 * Facts this code relies on:
 *   - Basic auth, base64("login:password").
 *   - The body is a JSON array, and a Live call takes exactly ONE task. So one
 *     grid point = one HTTP request = one billed SERP ($0.002 up to 100 results).
 *   - `location_coordinate` is "lat,lng,zoom" with max 7 decimals and zoom 3z–21z.
 *   - Results sit at tasks[0].result[0].items; organic listings have
 *     type "maps_search" and a 1-based `rank_group`; ads are "maps_paid_item".
 *   - status_code 20000 means OK, at the top level and per task.
 *   - Local Finder (checked live 2026-12-01, desktop and mobile): the same
 *     "lat,lng,zoom" coordinate (zoom 4z–18z) and `device`; items are type
 *     "local_pack" with `rank_group`, `title`, `cid`, `rating` and `is_paid`, but no
 *     place_id, category or coordinates. Billed per 10 results: depth 20 cost $0.004.
 *
 * Not verified: the exact work_hours.current_status strings, whether
 * `rank_group` skips ads, the 40102 "no results" task code, and the keyword
 * `place_id:` / `cid:` lookups on Business Info.
 */
import { parseBusinessInput } from "../parse";
import type { Business, Device, LatLng, Place, PointRanking, ScanSource } from "../types";
import { DEFAULT_ZOOM, type RankProvider, type RankRequest } from "./provider";

const API = "https://api.dataforseo.com/v3";
/**
 * Live Maps averages ~6-12 s, but under load a few calls take over 40 s (a 4-keyword
 * 9×9 run on 12-01-26 lost 16 points at 40 s). Wait longer before calling a point failed;
 * the browser also retries failed points once on its own (lib/geogrid/runner.ts).
 */
const TIMEOUT_MS = 90_000;
/** Workers allow 6 simultaneous outgoing connections per request. Stay under. */
const CONCURRENCY = 5;

interface DfsRating {
  value?: number | null;
  votes_count?: number | null;
}
interface DfsItem {
  type?: string;
  rank_group?: number;
  rank_absolute?: number;
  title?: string;
  address?: string | null;
  place_id?: string | null;
  cid?: string | null;
  feature_id?: string | null;
  category?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  is_claimed?: boolean | null;
  /** Local Finder: an ad. */
  is_paid?: boolean | null;
  rating?: DfsRating | null;
  work_hours?: { current_status?: string | null } | null;
  work_time?: { work_hours?: { current_status?: string | null } | null } | null;
}
interface DfsResponse {
  status_code?: number;
  status_message?: string;
  tasks?: DfsTask[];
}
interface DfsTask {
  id?: string;
  status_code?: number;
  status_message?: string;
  cost?: number;
  data?: { tag?: string | null } | null;
  /** SERP calls return `items`; tasks_ready returns the finished tasks themselves. */
  result?: { items?: DfsItem[] | null; id?: string; tag?: string | null }[] | null;
}

/** Docs show "open"/"close" on Maps SERP and "opened"/"closed" on Business Info. */
function openFrom(status?: string | null): boolean | null {
  if (!status) return null;
  if (/^open/i.test(status)) return true;
  if (/clos/i.test(status)) return false;
  return null;
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();

export function placeFromItem(item: DfsItem): Place {
  const name = item.title ?? "Unknown";
  return {
    key: item.place_id || (item.cid ? `cid:${item.cid}` : `${norm(name)}|${norm(item.address ?? "")}`),
    name,
    address: item.address ?? undefined,
    rating: item.rating?.value ?? undefined,
    reviews: item.rating?.votes_count ?? undefined,
    category: item.category ?? undefined,
    lat: item.latitude ?? undefined,
    lng: item.longitude ?? undefined,
    placeId: item.place_id ?? undefined,
    cid: item.cid ?? undefined,
    claimed: item.is_claimed ?? undefined,
    open: openFrom(item.work_hours?.current_status ?? item.work_time?.work_hours?.current_status),
  };
}

function businessFromItem(item: DfsItem): Business | null {
  if (item.latitude == null || item.longitude == null) return null;
  const p = placeFromItem(item);
  return { id: p.key, name: p.name, address: p.address ?? "", lat: item.latitude, lng: item.longitude, rating: p.rating, reviews: p.reviews, category: p.category, placeId: p.placeId, cid: p.cid, openNow: p.open };
}

const coord = (n: number) => +n.toFixed(7);

/** Where each source lives on the API. Live, task_post, tasks_ready and task_get hang off the same base. */
const BASE: Record<ScanSource, string> = { maps: "/serp/google/maps", pack: "/serp/google/local_finder" };

/** The task body for one grid point. Live and queued calls take the same fields. */
function serpTask(keyword: string, pt: LatLng, zoom: number, depth: number, opts: { language?: string; source?: ScanSource; device?: Device }) {
  // Local Finder accepts zoom 4z–18z; Maps 3z–21z.
  const z = opts.source === "pack" ? Math.min(18, Math.max(4, zoom || DEFAULT_ZOOM)) : zoom || DEFAULT_ZOOM;
  return {
    keyword,
    location_coordinate: `${coord(pt.lat)},${coord(pt.lng)},${z}z`,
    language_code: opts.language ?? "en",
    device: opts.device === "mobile" ? "mobile" : "desktop",
    // Maps defaults to "Search this area". At 14z the narrow mobile viewport
    // can exclude a business just one grid column away. Search from the pin.
    ...(opts.source === "pack" ? {} : { search_this_area: false }),
    depth,
  };
}

/** Organic listings of one SERP, best rank first. Ads ("maps_paid_item", or a paid Local Finder entry) are dropped. */
function rankedPlaces(items: DfsItem[], depth: number, source: ScanSource = "maps"): Place[] {
  return items
    .filter((it) => (source === "pack" ? it.type === "local_pack" && !it.is_paid : it.type === "maps_search"))
    .sort((a, b) => (a.rank_group ?? 0) - (b.rank_group ?? 0))
    .slice(0, depth)
    .map(placeFromItem);
}

/** One HTTP call. Throws on a bad login, an HTTP error or a request-level error status. */
async function call(auth: string, path: string, body?: unknown): Promise<DfsResponse> {
  const res = await fetch(`${API}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { Authorization: auth, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (res.status === 401) throw new Error("DataForSEO rejected the login. Check DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD.");
  if (res.status === 402) throw new Error("DataForSEO balance is too low. Add funds at app.dataforseo.com.");
  if (!res.ok) throw new Error(`DataForSEO HTTP ${res.status}`);
  const json = (await res.json()) as DfsResponse;
  if (json.status_code !== 20000) throw new Error(json.status_message || `DataForSEO status ${json.status_code}`);
  return json;
}

export function createDataForSeoProvider(login: string, password: string): RankProvider {
  const auth = `Basic ${btoa(`${login}:${password}`)}`;

  async function post(path: string, task: Record<string, unknown>): Promise<DfsItem[]> {
    return (await postTask(path, task)).items;
  }

  /** One Live task. Also returns what DataForSEO says it charged for it (USD). */
  async function postTask(path: string, task: Record<string, unknown>): Promise<{ items: DfsItem[]; cost?: number }> {
    const json = await call(auth, path, [task]);
    const task0 = json.tasks?.[0];
    if (!task0) throw new Error("DataForSEO returned no task");
    // 40102 "No Search Results" is a valid answer: nothing ranks at this point, so the business isn't found there.
    const cost = typeof task0.cost === "number" ? task0.cost : undefined;
    if (task0.status_code === 40102) return { items: [], cost };
    if (task0.status_code !== 20000) throw new Error(task0.status_message || `DataForSEO task status ${task0.status_code}`);
    return { items: task0.result?.[0]?.items ?? [], cost };
  }

  async function rankPoint(req: RankRequest, pt: LatLng & { i: number }): Promise<PointRanking> {
    try {
      const source = req.source === "pack" ? "pack" : "maps";
      const { items, cost } = await postTask(`${BASE[source]}/live/advanced`, serpTask(req.keyword, pt, req.zoom, req.depth, { language: req.language, source, device: req.device }));
      return { i: pt.i, places: rankedPlaces(items, req.depth, source), cost };
    } catch (e) {
      return { i: pt.i, places: [], error: e instanceof Error ? e.message : "Request failed" };
    }
  }

  return {
    id: "dataforseo",

    async rank(req) {
      const out: PointRanking[] = new Array(req.points.length);
      let next = 0;
      const worker = async () => {
        while (next < req.points.length) {
          const at = next++;
          out[at] = await rankPoint(req, req.points[at]);
        }
      };
      await Promise.all(Array.from({ length: Math.min(CONCURRENCY, req.points.length) }, worker));
      return out;
    },

    async searchBusinesses(query, near) {
      const input = parseBusinessInput(query);

      if (input.kind === "coords" && input.lat !== undefined && input.lng !== undefined) {
        // A bare location (service-area business with no listing to match).
        return [{ id: `manual:${input.lat},${input.lng}`, name: "Pinned location", address: `${input.lat}, ${input.lng}`, lat: input.lat, lng: input.lng }];
      }

      if (input.placeId || input.cid) {
        const items = await post("/business_data/google/my_business_info/live", {
          keyword: input.placeId ? `place_id:${input.placeId}` : `cid:${input.cid}`,
          location_code: 2840,
          language_code: "en",
        });
        const found = items.map(businessFromItem).filter((b): b is Business => b !== null);
        if (found.length) return found;
      }

      const text = input.name ?? query;
      const at = input.lat !== undefined && input.lng !== undefined ? { lat: input.lat, lng: input.lng } : near;
      const items = await post("/serp/google/maps/live/advanced", {
        keyword: text,
        ...(at ? { location_coordinate: `${coord(at.lat)},${coord(at.lng)},13z` } : { location_code: 2840 }),
        language_code: "en",
        depth: 10,
      });
      return items
        .filter((it) => it.type === "maps_search")
        .map(businessFromItem)
        .filter((b): b is Business => b !== null)
        .slice(0, 8);
    },
  };
}

/* ───────────── Queued ("Standard") mode: what scheduled scans use ─────────────
 *
 * The same SERP at 30% of the Live price ($0.0006 against $0.002), answered in
 * about five minutes instead of six seconds. Post the points, come back later:
 *
 *   task_post     up to 100 tasks per call, one coordinate each. Billed here: each
 *                 task comes back "20100 Task Created." with its `cost`.
 *   tasks_ready   finished tasks nobody has collected yet (up to 1,000, for the
 *                 whole account, 20 calls/min). Collecting a task takes it off the list.
 *   task_get      free, for 30 days. "40601 Task Handed." / "40602 Task In Queue."
 *                 mean not yet. It repeats the task's cost; we count it once, from task_post.
 *
 * Checked against the docs and real tasks on 2026-11-30. Local Finder has the same
 * four endpoints under /serp/google/local_finder, so each call names its source and a
 * scheduler tick posts and collects each source separately.
 */

export interface QueuedPoint extends LatLng {
  /** Our own label for the task, echoed back by DataForSEO (max 255 chars). */
  tag: string;
  keyword: string;
  depth: number;
  zoom: number;
  language?: string;
  device?: Device;
}

/** What posting one point came to: a task id and its price, or why it was refused. */
export interface PostedPoint {
  tag: string;
  id?: string;
  cost?: number;
  error?: string;
}

/** `resubmit`: the task itself broke, so posting the point again may work. */
export type QueuedResult = { state: "pending" } | { state: "done"; places: Place[] } | { state: "failed"; error: string; resubmit: boolean };

export interface RankQueue {
  /** Post up to MAX_TASKS_PER_POST points, all of one source (default Maps). Throws when the whole call fails. */
  post(points: QueuedPoint[], source?: ScanSource): Promise<PostedPoint[]>;
  /** Finished, uncollected tasks of one source on the account (not only ours). */
  ready(source?: ScanSource): Promise<{ id: string; tag?: string }[]>;
  /** Throws on a network or HTTP error, which says nothing about the task: ask again later. */
  get(id: string, depth: number, source?: ScanSource): Promise<QueuedResult>;
}

export const MAX_TASKS_PER_POST = 100;
/** Task not found, results expired, invalid field: asking again won't change the answer. */
const FINAL = new Set([40401, 40403, 40501]);

export function createDataForSeoQueue(login: string, password: string): RankQueue {
  const auth = `Basic ${btoa(`${login}:${password}`)}`;

  return {
    async post(points, source = "maps") {
      const json = await call(auth, `${BASE[source]}/task_post`, points.map((p) => ({ ...serpTask(p.keyword, p, p.zoom, p.depth, { language: p.language, source, device: p.device }), tag: p.tag })));
      const tasks = json.tasks ?? [];
      const byTag = new Map(tasks.map((t) => [t.data?.tag ?? "", t]));
      return points.map((p, n) => {
        // Tasks come back in the order sent; the echoed tag is the safer match.
        const t = byTag.get(p.tag) ?? tasks[n];
        if (!t) return { tag: p.tag, error: "DataForSEO returned no task" };
        const cost = typeof t.cost === "number" ? t.cost : undefined;
        if (t.status_code !== 20100 || !t.id) return { tag: p.tag, cost, error: t.status_message || `DataForSEO task status ${t.status_code}` };
        return { tag: p.tag, id: t.id, cost };
      });
    },

    async ready(source = "maps") {
      const json = await call(auth, `${BASE[source]}/tasks_ready`);
      const out: { id: string; tag?: string }[] = [];
      for (const t of json.tasks ?? []) for (const r of t.result ?? []) if (r.id) out.push({ id: r.id, tag: r.tag ?? undefined });
      return out;
    },

    async get(id, depth, source = "maps") {
      const json = await call(auth, `${BASE[source]}/task_get/advanced/${encodeURIComponent(id)}`);
      const t = json.tasks?.[0];
      if (!t) throw new Error("DataForSEO returned no task");
      if (t.status_code === 40601 || t.status_code === 40602) return { state: "pending" };
      // "No Search Results" is an answer: nothing ranks at this point.
      if (t.status_code === 40102) return { state: "done", places: [] };
      if (t.status_code !== 20000) return { state: "failed", error: t.status_message || `DataForSEO task status ${t.status_code}`, resubmit: !FINAL.has(t.status_code ?? 0) };
      return { state: "done", places: rankedPlaces(t.result?.[0]?.items ?? [], depth, source) };
    },
  };
}
