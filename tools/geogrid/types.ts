export type Unit = "km" | "mi";
export type GridShape = "square" | "circle";
export type ProviderId = "mock" | "dataforseo";
/**
 * Which Google results a scan reads.
 *   maps  the Google Maps list (DataForSEO Maps SERP)
 *   pack  Google Search's local pack and its "More places" list (DataForSEO Local Finder SERP)
 */
export type ScanSource = "maps" | "pack";
export type Device = "desktop" | "mobile";
export type RepeatUnit = "day" | "week" | "month";
/** Run again every `every` days/weeks/months, first on `start` (YYYY-MM-DD) at `time` (HH:MM, local). */
export interface RepeatRule {
  every: number;
  unit: RepeatUnit;
  start: string;
  time: string;
  /** IANA zone `start` and `time` are in (the browser's, captured when the scan is set up), so "9:00 AM" stays the user's 9 AM on the server. */
  tz?: string;
}
/** "weekly" / "monthly" are from older scans; new scans store a RepeatRule. */
export type Schedule = "once" | "weekly" | "monthly" | RepeatRule;

/** A repeat rule as the server keeps it: one per business + keyword. */
export interface ScanSchedule {
  id: string;
  businessId: string;
  keyword: string;
  /** Always carries its `tz`. */
  rule: RepeatRule;
  /** ISO time of the next run. Still set while paused: it is where a resume would pick up. */
  nextRunAt: string;
  active: boolean;
  lastScanId: string | null;
  /** One scan per source on every run. Missing on rules saved before migration 0007: Maps only. */
  sources?: ScanSource[];
  device?: Device;
}

export interface LatLng {
  lat: number;
  lng: number;
}

export interface GridSpec {
  shape: GridShape;
  /** Odd number 3–21. A circle uses the same lattice, clipped to a disc. */
  size: number;
  /** Distance between neighbouring points, in `unit`. */
  spacing: number;
  unit: Unit;
  center: LatLng;
  /** Lattice indexes (row * size + col) the user switched off. */
  disabled: number[];
}

export interface GridPoint extends LatLng {
  /** Lattice index: row * size + col. Stable across shapes. */
  i: number;
  row: number;
  col: number;
}

export interface Business extends LatLng {
  id: string;
  name: string;
  address: string;
  rating?: number;
  reviews?: number;
  category?: string;
  placeId?: string;
  cid?: string;
  /** Open right now, when the provider knows. */
  openNow?: boolean | null;
}

/** One listing seen in a scan. `key` is how we recognise it again across points. */
export interface Place {
  key: string;
  name: string;
  address?: string;
  rating?: number;
  reviews?: number;
  category?: string;
  lat?: number;
  lng?: number;
  placeId?: string;
  cid?: string;
  claimed?: boolean;
  /** Open when the scan saw it (provider's "current status"). */
  open?: boolean | null;
}

export interface PointResult extends LatLng {
  i: number;
  /** Indexes into `scan.places`, best rank first. */
  ranked: number[];
  error?: string;
  /** Lite scans only: the scanned business's rank here (null = not found). `ranked` is empty. */
  rank?: number | null;
}

export interface Scan {
  id: string;
  /** Scans started together (one per keyword) share a run id. */
  runId: string;
  createdAt: string;
  business: Business;
  keyword: string;
  grid: GridSpec;
  /** How many results we asked for per point. Not found = worse than this. */
  depth: number;
  zoom: number;
  provider: ProviderId;
  /** Missing on scans made before Local Pack and mobile existed: Google Maps on desktop. Read with sourceOf / deviceOf. */
  source?: ScanSource;
  device?: Device;
  places: Place[];
  /** Only points that have come back. Pending points are simply missing. */
  points: PointResult[];
  /** Index of the scanned business in `places`. */
  targetIdx: number;
  openAtScan: boolean | null;
  status: "running" | "complete" | "partial";
  /** Total points this scan should have. */
  total: number;
  /** USD. What DataForSEO reported per task when `costSource` is "actual", otherwise our estimate. */
  cost: number;
  costSource?: "actual" | "estimate";
  schedule: Schedule;
  /** A scheduled run the server is still collecting (see lib/server/scheduler.ts). Removed when it finishes. */
  queued?: boolean;
  /**
   * Whose DataForSEO account ran it: "platform" (HeatmapSEO's, out of the plan's included
   * scans) or "own" (the workspace's own key). Missing on scans made before December 2026.
   */
  key?: "platform" | "own";
  /**
   * A list entry from server storage: competitors and per-point lists are left
   * out and each point only carries the business's own `rank`. Enough for cards,
   * history and date comparisons; load the full scan before showing its detail.
   */
  lite?: boolean;
  /** Set while a public share link is on. Kept beside the scan on the server, never inside its JSON. */
  shareToken?: string | null;
}

/** What a provider returns for one grid point. */
export interface PointRanking {
  i: number;
  places: Place[];
  error?: string;
  /** USD the provider charged for this point, when it says. */
  cost?: number;
}
