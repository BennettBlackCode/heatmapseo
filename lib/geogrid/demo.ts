import { mockOpenAt, mockRank, SAMPLE_BUSINESSES } from "@/tools/geogrid/providers/mock";
import { DEFAULT_ZOOM } from "@/tools/geogrid/providers/provider";
import { activePoints } from "@/tools/geogrid/grid";
import { mergeResults, newScan } from "@/tools/geogrid/scan";
import type { GridShape, Scan, ScanSource } from "@/tools/geogrid/types";

/** Build one finished demo scan, in memory, with no network. */
export function demoScan(args: { id: string; businessId: string; keyword: string; size: number; spacing: number; shape?: GridShape; at: string; runId?: string; source?: ScanSource }): Scan {
  const base = SAMPLE_BUSINESSES.find((b) => b.id === args.businessId) ?? SAMPLE_BUSINESSES[0];
  const business = { ...base, openNow: mockOpenAt(base, new Date(args.at)) };
  const grid = { shape: args.shape ?? "square", size: args.size, spacing: args.spacing, unit: "mi" as const, center: { lat: base.lat, lng: base.lng }, disabled: [] };
  const scan = newScan({ id: args.id, runId: args.runId ?? args.id, business, keyword: args.keyword, grid, depth: 20, zoom: DEFAULT_ZOOM, provider: "mock", source: args.source, createdAt: args.at });
  const merged = mergeResults(scan, mockRank({ business, keyword: args.keyword, points: activePoints(grid), depth: 20, at: args.at, source: args.source }));
  return { ...merged, status: "complete" };
}

/**
 * Sample scans shown on first run so every screen has something in it.
 * Fixed dates and ids: the demo looks the same for everyone, every time.
 */
export function demoScans(): Scan[] {
  const out: Scan[] = [];
  const weekly = (prefix: string, businessId: string, keyword: string, size: number, spacing: number, dates: string[], shape?: GridShape) =>
    dates.forEach((at, n) => out.push(demoScan({ id: `${prefix}-${n + 1}`, businessId, keyword, size, spacing, shape, at })));

  // Times are UTC; 15:00–21:00Z is the working day in Texas, 03:10Z is the evening before (closed).
  weekly("demo-plumber", "mock:austin-plumbing", "plumber near me", 11, 1, ["2026-11-09T16:00:00Z", "2026-11-16T16:02:00Z", "2026-11-24T03:10:00Z", "2026-11-30T16:04:00Z"]);
  weekly("demo-emergency", "mock:austin-plumbing", "emergency plumber", 11, 1, ["2026-11-16T16:10:00Z", "2026-11-30T16:12:00Z"]);
  weekly("demo-roof", "mock:lone-star-roofing", "roof repair austin", 13, 1, ["2026-11-13T17:30:00Z", "2026-11-27T17:31:00Z"], "circle");
  weekly("demo-hvac", "mock:hill-country-hvac", "ac repair", 9, 0.75, ["2026-11-15T19:00:00Z", "2026-11-29T19:00:00Z"]);
  weekly("demo-dental", "mock:mile-high-dental", "dentist near me", 7, 1.5, ["2026-11-28T18:20:00Z"]);
  return out;
}
