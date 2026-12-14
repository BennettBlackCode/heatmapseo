import type { Business, Device, LatLng, PointRanking, ProviderId, ScanSource } from "../types";

export interface RankRequest {
  business: Business;
  keyword: string;
  points: (LatLng & { i: number })[];
  /** Results to fetch per point. */
  depth: number;
  /** Google Maps zoom level the search is made at. */
  zoom: number;
  language?: string;
  /** Google Maps (default) or the 3-pack on Google Search. */
  source?: ScanSource;
  /** Desktop (default) or mobile results. */
  device?: Device;
  /** ISO time of the scan. Only the demo provider uses it (for repeatable history). */
  at?: string;
}

/**
 * Where rank data comes from. One call ranks a small batch of grid points;
 * the caller (app/api/geogrid/rank) decides the batch size.
 *
 * A provider never throws for one bad point: it returns that point with `error`
 * set, so one timeout doesn't lose a whole scan.
 */
export interface RankProvider {
  id: ProviderId;
  rank(req: RankRequest): Promise<PointRanking[]>;
  /** Free text, a Google Maps URL, a Place ID, a CID or "lat,lng". */
  searchBusinesses(query: string, near?: LatLng): Promise<Business[]>;
}

/** Default Maps zoom for a grid point. 14z ≈ a few miles across, close to what a phone shows for "near me". */
export const DEFAULT_ZOOM = 14;
export const DEPTHS = [20, 50, 100];
/**
 * Points per call to /api/geogrid/rank. Matches the server's per-request
 * concurrency (5), so each request is a single round of DataForSEO calls and
 * one slow point never holds up a queue behind it. See the route's limits note.
 */
export const POINTS_PER_REQUEST = 5;
