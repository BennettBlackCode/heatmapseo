"use client";

import { scanStore } from "@/lib/geogrid/store";
import { competitorStats } from "@/tools/geogrid/grid";
import type { Business } from "@/tools/geogrid/types";
import { MAX_COMPETITORS, refOf, type BusinessRef } from "@/tools/gbp-audit/types";

export interface ScanCompetitors {
  keyword: string;
  createdAt: string;
  /** Best average rank first, up to MAX_COMPETITORS. */
  refs: BusinessRef[];
}

/**
 * The businesses that outrank everyone else in this business's newest geo-grid
 * scan. They are the listings it actually has to beat, and reading them is free.
 * Null when the business has no finished scan.
 */
export async function competitorsFromScans(business: Business): Promise<ScanCompetitors | null> {
  await scanStore.ready();
  const same = (b: Business) => b.id === business.id || (!!b.placeId && b.placeId === business.placeId) || (!!b.cid && b.cid === business.cid);
  // The snapshot is newest first.
  const newest = scanStore.getSnapshot().scans.find((s) => same(s.business) && s.status !== "running" && s.points.some((p) => !p.error));
  if (!newest) return null;
  const scan = await scanStore.ensureFull(newest.id);
  if (!scan || scan.lite) return null;
  const refs = competitorStats(scan)
    .filter((c) => c.idx !== scan.targetIdx)
    .slice(0, MAX_COMPETITORS)
    .map((c) => scan.places[c.idx])
    .map((p) => ({ ...refOf(p), rating: p.rating, reviews: p.reviews }));
  return refs.length ? { keyword: scan.keyword, createdAt: scan.createdAt, refs } : null;
}
