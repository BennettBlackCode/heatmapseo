import { activePoints, depthFor, estimateCost, GRID_SIZES } from "../../tools/geogrid/grid";
import { sourceOf, type ScanSummary } from "../../tools/geogrid/scan";
import type { RankRequest } from "../../tools/geogrid/providers/provider";
import type { Scan } from "../../tools/geogrid/types";
import type { D1 } from "./d1";
import { maxGridFor, type Plan } from "./entitlements";
import { scanBudgetRefusal } from "./spend";
import type { ScanKeys } from "./tenant";

/** A browser checkpoint can update the results, never the server's choice of key or the paid search. */
export function checkpoint(stored: Scan, update: Scan): Scan | null {
  const answered = new Set(update.points.filter((p) => !p.error).map((p) => p.i));
  if (stored.points.some((p) => !p.error && !answered.has(p.i))) return null;
  const { points, places, cost, costSource, openAtScan, status } = update;
  return { ...stored, points, places, cost, costSource, openAtScan, status };
}

/** Resolve a live batch from the scan the server already counted, even when a workspace has both keys. */
export async function liveBatch(db: D1, ws: { id: string; plan: Plan; keys: ScanKeys }, id: string, request: RankRequest) {
  const row = await db.prepare("SELECT summary, instant_points FROM scans WHERE id = ?1 AND org_id = ?2").bind(id, ws.id).first<{ summary: string; instant_points: string | null }>();
  if (!row) return { error: "Scan not found.", status: 404 } as const;
  const scan = JSON.parse(row.summary) as ScanSummary;
  // Older own-key and self-hosted scans can still resume. No stored key
  // ever implies permission to use a hosted plan's platform credentials.
  const key = scan.key ?? (ws.keys.own ? "own" : ws.plan === "selfhost" ? "platform" : undefined);
  if (scan.provider !== "dataforseo" || scan.queued || !key) {
    return { error: "Start an Instant scan before requesting live results.", status: 403 } as const;
  }
  const dataforseo = ws.keys[key];
  if (!dataforseo) return { error: "The DataForSEO key for this scan is no longer available.", status: 403 } as const;
  const source = sourceOf(scan);
  const depth = depthFor(source, scan.depth);
  const validGrid = GRID_SIZES.includes(scan.grid.size) && scan.grid.size <= maxGridFor(ws.plan, key === "own");
  if (!validGrid || scan.business.id !== request.business.id || scan.keyword !== request.keyword || source !== request.source || depth !== request.depth || scan.zoom !== request.zoom) {
    return { error: "The search doesn't match this scan.", status: 400 } as const;
  }
  const grid = new Map(activePoints(scan.grid).map((p) => [p.i, p]));
  const done = new Set(scan.i.filter((_, n) => scan.r[n] !== -1));
  for (const p of request.points) {
    const point = grid.get(p.i);
    if (!point || point.lat !== p.lat || point.lng !== p.lng || done.has(p.i)) {
      return { error: "Only missing or failed points on this grid can be requested.", status: 400 } as const;
    }
    done.add(p.i);
  }
  const refused = await scanBudgetRefusal(db, ws, key, !!ws.keys.own, estimateCost(request.points.length, 1, depth, "live", source).usd);
  if (refused) return { error: refused, status: 402 } as const;
  // Only the server can grant these points, in the same transaction as the new scan.
  // Reserve the whole batch atomically so concurrent tabs cannot spend it twice.
  // After the 90-second provider timeout, allow one recovery of a lost response.
  // An abandoned browser checkpoint must not allow unlimited paid replays.
  const included = key === "platform" && ws.plan !== "selfhost";
  if (included) {
    if (!row.instant_points) return { error: "This scan has no included Instant points.", status: 403 } as const;
    const prior = JSON.parse(row.instant_points) as Record<number, number>;
    const now = Date.now();
    const locks = Object.fromEntries(request.points.map(({ i }) => [i, prior[i] === 0 ? now + 120_000 : Number.MAX_SAFE_INTEGER]));
    const reserved = await db.prepare(
      `UPDATE scans SET instant_points = json_patch(instant_points, ?3)
       WHERE id = ?1 AND org_id = ?2 AND instant_points IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM json_each(?3) p
                       WHERE COALESCE(json_extract(instant_points, '$.' || p.key), ?4 + 1) > ?4)`,
    ).bind(id, ws.id, JSON.stringify(locks), now).run();
    if (!reserved.meta?.changes) return { error: "These points aren't available for an Instant scan.", status: 409 } as const;
  }
  return { creds: { source: key, dataforseo }, included };
}

/** Failed provider calls can be retried immediately, without taking another scan. */
export async function releaseFailed(db: D1, orgId: string, id: string, failed: { i: number }[]) {
  if (!failed.length) return;
  const unlock = Object.fromEntries(failed.map(({ i }) => [i, 0]));
  await db.prepare("UPDATE scans SET instant_points = json_patch(instant_points, ?3) WHERE id = ?1 AND org_id = ?2 AND instant_points IS NOT NULL")
    .bind(id, orgId, JSON.stringify(unlock)).run()
    .catch(() => console.warn("[geogrid] Failed points will unlock when their reservations expire."));
}
