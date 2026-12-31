import { activePoints, distanceKm, estimateCost } from "./grid";
import type { Business, Device, GridSpec, Place, PointRanking, ProviderId, Scan, ScanSource, Schedule } from "./types";

export const SOURCES: ScanSource[] = ["maps", "pack"];
export const DEVICES: Device[] = ["desktop", "mobile"];
export const SOURCE_LABEL: Record<ScanSource, string> = { maps: "Google Maps", pack: "3-pack" };
export const DEVICE_LABEL: Record<Device, string> = { desktop: "Desktop", mobile: "Mobile" };

/** A scan's source and device. Scans from before they existed read Google Maps on desktop. */
export const sourceOf = (s: { source?: ScanSource }): ScanSource => (s.source === "pack" ? "pack" : "maps");
export const deviceOf = (s: { device?: Device }): Device => (s.device === "mobile" ? "mobile" : "desktop");
/** "Google Maps · Desktop" */
export const variantLabel = (s: { source?: ScanSource }) => SOURCE_LABEL[sourceOf(s)];
/** Same source: the scans a history or comparison should line up. Device is not a split (old desktop scans line up with new mobile ones). */
export const sameVariant = (a: { source?: ScanSource }, b: { source?: ScanSource }) => sourceOf(a) === sourceOf(b);

export const isSource = (v: unknown): v is ScanSource => v === "maps" || v === "pack";
export const isDevice = (v: unknown): v is Device => v === "desktop" || v === "mobile";
/** Sources from a request body: an array or one value. Unknown values are dropped; nothing valid means Maps. */
export function parseSources(v: unknown): ScanSource[] {
  const list = (Array.isArray(v) ? v : [v]).filter(isSource);
  return list.length ? SOURCES.filter((s) => list.includes(s)) : ["maps"];
}

const norm = (s: string) => s.toLowerCase().replace(/&/g, " and ").replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();

/** Is this listing the business we're scanning for? IDs first, then name + location. */
export function isTarget(place: Place, business: Business) {
  if (place.key === business.id) return true;
  if (place.placeId && business.placeId) return place.placeId === business.placeId;
  if (place.cid && business.cid) return place.cid === business.cid;
  const name = norm(place.name);
  // Symbol-only names normalise to "": never a match.
  if (!name || name !== norm(business.name)) return false;
  return place.lat == null || place.lng == null || distanceKm({ lat: place.lat, lng: place.lng }, business) < 1.5;
}

export function newScan(args: {
  id: string;
  runId: string;
  business: Business;
  keyword: string;
  grid: GridSpec;
  depth: number;
  zoom: number;
  provider: ProviderId;
  source?: ScanSource;
  device?: Device;
  schedule?: Schedule;
  createdAt?: string;
}): Scan {
  const { business } = args;
  return {
    id: args.id,
    runId: args.runId,
    createdAt: args.createdAt ?? new Date().toISOString(),
    business,
    keyword: args.keyword,
    grid: args.grid,
    depth: args.depth,
    zoom: args.zoom,
    provider: args.provider,
    source: sourceOf(args),
    device: deviceOf(args),
    // The scanned business is always place 0, so "targetIdx" never moves.
    places: [{ key: business.id, name: business.name, address: business.address, rating: business.rating, reviews: business.reviews, category: business.category, lat: business.lat, lng: business.lng, placeId: business.placeId, cid: business.cid }],
    points: [],
    targetIdx: 0,
    openAtScan: business.openNow ?? null,
    status: "running",
    total: activePoints(args.grid).length,
    cost: 0,
    schedule: args.schedule ?? "once",
  };
}

/** Fold a batch of provider results into a scan. Returns a new scan object. */
export function mergeResults(scan: Scan, results: PointRanking[]): Scan {
  const places = [...scan.places];
  const index = new Map(places.map((p, i) => [p.key, i]));
  const coords = new Map(activePoints(scan.grid).map((p) => [p.i, p]));
  const done = new Set(scan.points.map((p) => p.i));
  const points = [...scan.points];
  let openAtScan = scan.openAtScan;
  let billed = 0;
  let charged = 0;
  let reported = false;

  for (const r of results) {
    const at = coords.get(r.i);
    if (!at || done.has(r.i)) continue;
    done.add(r.i);
    if (typeof r.cost === "number") {
      charged += r.cost;
      reported = true;
    }
    if (r.error) {
      points.push({ i: r.i, lat: at.lat, lng: at.lng, ranked: [], error: r.error });
      continue;
    }
    billed++;
    const ranked: number[] = [];
    for (const place of r.places) {
      let idx: number;
      if (isTarget(place, scan.business)) {
        idx = 0;
        // Keep what Google says about the listing over what the picker had.
        places[0] = { ...places[0], rating: place.rating ?? places[0].rating, reviews: place.reviews ?? places[0].reviews, category: place.category ?? places[0].category, claimed: place.claimed ?? places[0].claimed, open: place.open ?? places[0].open };
        if (place.open != null) openAtScan = place.open;
      } else {
        const known = index.get(place.key);
        if (known === undefined) {
          idx = places.length;
          places.push(place);
          index.set(place.key, idx);
        } else idx = known;
      }
      if (!ranked.includes(idx)) ranked.push(idx);
    }
    points.push({ i: r.i, lat: at.lat, lng: at.lng, ranked });
  }

  if (scan.provider === "mock") return { ...scan, places, points, openAtScan, cost: 0 };
  // Prefer what the provider billed; estimate only when it didn't say.
  const cost = +(scan.cost + (reported ? charged : estimateCost(billed, 1, scan.depth, "live", sourceOf(scan)).usd)).toFixed(6);
  const costSource = reported && scan.costSource !== "estimate" ? "actual" : (scan.costSource ?? (reported ? "actual" : "estimate"));
  return { ...scan, places, points, openAtScan, cost, costSource };
}

/** Points that still need an answer. */
export function pendingPoints(scan: Scan) {
  const done = new Set(scan.points.map((p) => p.i));
  return activePoints(scan.grid).filter((p) => !done.has(p.i));
}

/** The order a scan is filled in: centre first, so the map fills outward from the business. */
export function scanOrder(scan: Scan) {
  return pendingPoints(scan).sort((a, b) => distanceKm(a, scan.grid.center) - distanceKm(b, scan.grid.center));
}

/** Results for points that never got an answer (a failed request, a task that gave up). */
export const failedResults = (points: { i: number }[], error: string): PointRanking[] => points.map((p) => ({ i: p.i, places: [], error }));

/** Close a scan once nothing more is coming: "complete" when every point answered (failed ones included), otherwise "partial". */
export function finishScan(scan: Scan): Scan {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { queued, ...rest } = scan;
  return { ...rest, status: pendingPoints(scan).length ? "partial" : "complete" };
}

export const failedCount = (scan: Scan) => scan.points.filter((p) => p.error).length;

/** Drop failed points so they can be requested again. */
export const withoutFailed = (scan: Scan): Scan => ({ ...scan, points: scan.points.filter((p) => !p.error) });

/* ───────────── Lite scans: the compact form lists are served in ───────────── */

/** Wire format of a lite scan. Ranks are packed as two parallel arrays. */
export interface ScanSummary extends Omit<Scan, "places" | "points" | "lite" | "shareToken"> {
  target: Place;
  /** Lattice indexes of the points that have come back… */
  i: number[];
  /** …and the business's rank at each: a number, null (not found) or -1 (the point failed). */
  r: (number | null)[];
}

export function toSummary(scan: Scan): ScanSummary {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { places, points, lite, shareToken, ...rest } = scan;
  const i: number[] = [];
  const r: (number | null)[] = [];
  for (const p of points) {
    i.push(p.i);
    if (p.error) r.push(-1);
    else if (p.rank !== undefined) r.push(p.rank);
    else {
      const at = p.ranked.indexOf(scan.targetIdx);
      r.push(at === -1 ? null : at + 1);
    }
  }
  return { ...rest, targetIdx: 0, target: places[scan.targetIdx], i, r };
}

export function fromSummary(s: ScanSummary): Scan {
  const { target, i, r, ...rest } = s;
  return {
    ...rest,
    places: [target],
    targetIdx: 0,
    points: i.map((idx, n) => (r[n] === -1 ? { i: idx, lat: 0, lng: 0, ranked: [], error: "failed" } : { i: idx, lat: 0, lng: 0, ranked: [], rank: r[n] })),
    lite: true,
  };
}

/** Loose structural check for scans arriving over the network or from a file. */
export function isScanLike(v: unknown): v is Scan {
  const s = v as Partial<Scan> | null;
  return !!s && typeof s.id === "string" && typeof s.keyword === "string" && typeof s.createdAt === "string" && !!s.business && typeof s.business.id === "string" && !!s.grid && Array.isArray(s.points) && Array.isArray(s.places) && s.places.length > 0;
}
