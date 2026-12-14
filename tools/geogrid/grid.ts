import type { GridPoint, GridSpec, LatLng, Scan, ScanSource, Unit } from "./types";

export const KM_PER_MI = 1.609344;
const KM_PER_DEG_LAT = 110.574;
export const GRID_SIZES = [3, 5, 7, 9, 11, 13, 15, 17, 19, 21];

export const toKm = (v: number, unit: Unit) => (unit === "mi" ? v * KM_PER_MI : v);

export function distanceKm(a: LatLng, b: LatLng) {
  const x = (b.lng - a.lng) * 111.32 * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180);
  const y = (b.lat - a.lat) * KM_PER_DEG_LAT;
  return Math.hypot(x, y);
}

/** Move `km` east and north of a point. */
export function offset(p: LatLng, eastKm: number, northKm: number): LatLng {
  return {
    lat: +(p.lat + northKm / KM_PER_DEG_LAT).toFixed(6),
    lng: +(p.lng + eastKm / (111.32 * Math.cos((p.lat * Math.PI) / 180))).toFixed(6),
  };
}

/** A circle keeps lattice points inside a disc that reaches the edge midpoints. */
function inShape(spec: GridSpec, row: number, col: number) {
  if (spec.shape === "square") return true;
  const half = (spec.size - 1) / 2;
  return (row - half) ** 2 + (col - half) ** 2 <= (half + 0.3) ** 2;
}

/** Every point of the shape, including ones the user switched off. */
export function latticePoints(spec: GridSpec): GridPoint[] {
  const { size, center } = spec;
  const half = (size - 1) / 2;
  const step = toKm(spec.spacing, spec.unit);
  const out: GridPoint[] = [];
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      if (!inShape(spec, row, col)) continue;
      out.push({ i: row * size + col, row, col, ...offset(center, (col - half) * step, (half - row) * step) });
    }
  }
  return out;
}

/** The points a scan will actually request. */
export function activePoints(spec: GridSpec): GridPoint[] {
  const off = new Set(spec.disabled);
  return latticePoints(spec).filter((p) => !off.has(p.i));
}

/** Centre-to-edge distance in the grid's own unit. */
export const gridRadius = (spec: GridSpec) => ((spec.size - 1) / 2) * spec.spacing;

export function gridArea(spec: GridSpec) {
  const r = gridRadius(spec);
  return spec.shape === "circle" ? Math.PI * r * r : (2 * r) ** 2;
}

/** [[west, south], [east, north]] around the whole lattice. */
export function gridBounds(spec: GridSpec): [[number, number], [number, number]] {
  const r = toKm(gridRadius(spec), spec.unit);
  const sw = offset(spec.center, -r, -r);
  const ne = offset(spec.center, r, r);
  return [[sw.lng, sw.lat], [ne.lng, ne.lat]];
}

export const fmtNum = (n: number, max = 1) => (+n.toFixed(max)).toLocaleString("en-US");

export function gridLabel(spec: GridSpec) {
  return spec.shape === "circle" ? `⌀${spec.size}` : `${spec.size}×${spec.size}`;
}

/** "11×11 · 1 mi apart · covers 100 mi²" */
export function describeGrid(spec: GridSpec) {
  const u = spec.unit;
  const parts = [gridLabel(spec) + (spec.shape === "circle" ? " circle" : ""), `${fmtNum(spec.spacing, 2)} ${u} apart`];
  if (spec.shape === "circle") parts.push(`${fmtNum(gridRadius(spec))} ${u} radius`);
  parts.push(`covers ${fmtNum(gridArea(spec))} ${u}²`);
  return parts.join(" · ");
}

/** True when two scans can't be compared point for point. */
export function sameGrid(a: GridSpec, b: GridSpec) {
  return a.shape === b.shape && a.size === b.size && Math.abs(toKm(a.spacing, a.unit) - toKm(b.spacing, b.unit)) < 0.01 && distanceKm(a.center, b.center) < 0.05;
}

/* ───────────────────────── Metrics ───────────────────────── */

/**
 * Visibility weights (the Whitespark convention agencies already know):
 * #1 = 20, #2 = 18, #3 = 15, #4–6 = 5, #7–10 = 3, #11–20 = 1, worse = 0.
 */
export const VIS_WEIGHTS = [
  { label: "1", from: 1, to: 1, w: 20 },
  { label: "2", from: 2, to: 2, w: 18 },
  { label: "3", from: 3, to: 3, w: 15 },
  { label: "4–6", from: 4, to: 6, w: 5 },
  { label: "7–10", from: 7, to: 10, w: 3 },
  { label: "11–20", from: 11, to: 20, w: 1 },
] as const;
export const VIS_MAX = 20;

export interface Metrics {
  /** Points with an answer. */
  n: number;
  found: number;
  top3: number;
  /** Sum of ranks, with not-found counted as depth + 1. */
  rankSum: number;
  /** Average rank over every point; not found counts as depth + 1. */
  avgRank: number | null;
  /** Average over only the points where the business showed up. */
  avgFound: number | null;
  /** Share of points in the top 3 (share of local voice), 0–1. */
  solv: number;
  /** Weighted visibility, 0–1. */
  visibility: number;
  visPoints: number;
  visRows: { label: string; w: number; count: number }[];
  foundPct: number;
  buckets: { key: "top3" | "top10" | "top20" | "deep" | "none"; label: string; count: number }[];
  notFoundAs: number;
}

/** `null` = searched but not found. Skip points that errored or haven't returned. */
export function computeMetrics(ranks: (number | null)[], depth = 20): Metrics {
  const n = ranks.length;
  const notFoundAs = depth + 1;
  const found = ranks.filter((r): r is number => r !== null);
  const count = (a: number, b: number) => found.filter((r) => r >= a && r <= b).length;
  const rankSum = ranks.reduce<number>((s, r) => s + (r ?? notFoundAs), 0);
  const visRows = VIS_WEIGHTS.map((v) => ({ label: v.label, w: v.w, count: count(v.from, v.to) }));
  const visPoints = visRows.reduce((s, v) => s + v.w * v.count, 0);
  const top3 = count(1, 3);
  const buckets: Metrics["buckets"] = [
    { key: "top3", label: "1–3", count: top3 },
    { key: "top10", label: "4–10", count: count(4, 10) },
  ];
  // A 3-pack scan reads only the top 10: it has nothing to put in 11–20.
  if (depth > 10) buckets.push({ key: "top20", label: "11–20", count: count(11, 20) });
  if (depth > 20) buckets.push({ key: "deep", label: `21–${depth}`, count: count(21, Infinity) });
  buckets.push({ key: "none", label: "Not found", count: n - found.length });
  return {
    n,
    found: found.length,
    top3,
    rankSum,
    avgRank: n ? rankSum / n : null,
    avgFound: found.length ? found.reduce((a, b) => a + b, 0) / found.length : null,
    solv: n ? top3 / n : 0,
    visibility: n ? visPoints / (VIS_MAX * n) : 0,
    visPoints,
    visRows,
    foundPct: n ? found.length / n : 0,
    buckets,
    notFoundAs,
  };
}

/** Rank of one place at every returned point: lattice index → rank, or null when not found. */
export function ranksOf(scan: Scan, placeIdx: number): Map<number, number | null> {
  const out = new Map<number, number | null>();
  for (const p of scan.points) {
    if (p.error) continue;
    if (p.rank !== undefined && placeIdx === scan.targetIdx) {
      out.set(p.i, p.rank);
      continue;
    }
    const at = p.ranked.indexOf(placeIdx);
    out.set(p.i, at === -1 ? null : at + 1);
  }
  return out;
}

export const scanMetrics = (scan: Scan, placeIdx = scan.targetIdx) => computeMetrics([...ranksOf(scan, placeIdx).values()], scan.depth);

export interface CompetitorStat {
  idx: number;
  avgRank: number;
  solv: number;
  found: number;
}

/** Every place in the scan, best average rank first. */
export function competitorStats(scan: Scan): CompetitorStat[] {
  const ok = scan.points.filter((p) => !p.error);
  const n = ok.length;
  if (!n) return [];
  const sum = new Float64Array(scan.places.length);
  const top3 = new Uint32Array(scan.places.length);
  const found = new Uint32Array(scan.places.length);
  for (const p of ok) {
    p.ranked.forEach((idx, r) => {
      sum[idx] += r + 1;
      found[idx]++;
      if (r < 3) top3[idx]++;
    });
  }
  const nf = scan.depth + 1;
  return scan.places
    .map((_, idx) => ({ idx, avgRank: (sum[idx] + (n - found[idx]) * nf) / n, solv: top3[idx] / n, found: found[idx] }))
    .filter((c) => c.found > 0 || c.idx === scan.targetIdx)
    .sort((a, b) => a.avgRank - b.avgRank);
}

/* ───────────────────────── Cost ───────────────────────── */

/**
 * DataForSEO SERP prices, the same for Google Maps and Google Local Finder
 * (dataforseo.com/pricing/serp/google-maps-serp-api and
 * dataforseo.com/pricing/google-serp/google-local-finder-serp-api, checked 2026-12-01
 * and confirmed against real task costs):
 *   live    $0.002   answered in ~6 s; what a scan run from the browser uses
 *   queued  $0.0006  the Standard queue, ~5 min; what server scans and repeats use
 * What one "SERP" holds differs: Maps bills per 100 results, Local Finder per 10
 * (a real depth-20 Local Finder call cost $0.004 on 2026-12-01). Device doesn't change
 * the price. Shown as an estimate; the real charge comes back per task.
 */
export const USD_PER_SERP = 0.002;
export const USD_PER_SERP_QUEUED = 0.0006;

/** Billed SERPs for one point: how many result pages `depth` spans for this source. */
export const serpsPerPoint = (depth: number, source: ScanSource = "maps") => Math.ceil(depth / (source === "pack" ? 10 : 100));

/**
 * A 3-pack scan reads the top 10 on Google Search, whatever depth the Maps scan uses.
 * That is one billed page, so it costs the same as a Maps point, and the top 10 is
 * plenty to see who holds the three spots.
 */
export const PACK_DEPTH = 10;
/** The depth a scan of this source reads when the run asks for `depth`. */
export const depthFor = (source: ScanSource, depth: number) => (source === "pack" ? Math.min(depth, PACK_DEPTH) : depth);

export function estimateCost(points: number, keywords: number, depth = 20, mode: "live" | "queued" = "live", source: ScanSource = "maps") {
  const requests = points * keywords;
  return { requests, usd: requests * serpsPerPoint(depth, source) * (mode === "queued" ? USD_PER_SERP_QUEUED : USD_PER_SERP) };
}

/** A run that asks for `depth`, across its sources: one scan per source, the 3-pack's at its own depth (`depthFor`). */
export function estimateRun(points: number, keywords: number, depth: number, mode: "live" | "queued", sources: ScanSource[]) {
  const parts = sources.map((s) => estimateCost(points, keywords, depthFor(s, depth), mode, s));
  return { requests: parts.reduce((a, p) => a + p.requests, 0), usd: parts.reduce((a, p) => a + p.usd, 0) };
}

export const fmtUsd = (n: number) => `$${n < 0.1 && n > 0 ? n.toFixed(3) : n.toFixed(2)}`;
