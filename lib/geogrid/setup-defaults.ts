/**
 * What a new scan's setup starts from when it follows an earlier scan: "New scan"
 * from a result, from a client's page, or picking a business scanned before.
 */
import { distanceKm } from "../../tools/geogrid/grid";
import { DEPTHS } from "../../tools/geogrid/providers/provider";
import { sourceOf } from "../../tools/geogrid/scan";
import type { Business, GridSpec, Scan } from "../../tools/geogrid/types";
import type { WorkspaceView } from "../server/workspace";

/** Self-hosts have no allowance. Hosted runs default to Instant when the whole run fits the plan. */
export function scanSetup(ws: Pick<WorkspaceView, "plan" | "scansLeft" | "month" | "platformMaxGrid" | "ownKey"> | null, gridSize: number, units: number) {
  if (ws?.plan === "selfhost") return { left: null, included: false, over: false, defaultSpeed: "live" } as const;
  const left = ws?.month ? Math.max(0, ws.month.included - ws.month.used) : (ws?.scansLeft ?? null);
  const included = !!ws && left !== null && gridSize <= ws.platformMaxGrid && units <= left;
  const over = left !== null && !included && !ws?.ownKey;
  return { left, included, over, defaultSpeed: included ? "live" : "queued" } as const;
}

/** A grid in setup. A null centre follows the business. */
export type SetupGrid = Omit<GridSpec, "center"> & { center: GridSpec["center"] | null };

/**
 * What a scan's run used: the depth its Google Maps scan read (a 3-pack scan reads only
 * the top 10) and whether the run also scanned the 3-pack.
 */
export function runSettings(scan: Scan, scans: Scan[]): { depth: number; pack: boolean } {
  const run = [scan, ...scans.filter((s) => s.runId === scan.runId && s.id !== scan.id)];
  const depth = Math.max(...run.map((s) => s.depth));
  return { depth: DEPTHS.includes(depth) ? depth : DEPTHS[0], pack: run.some((s) => sourceOf(s) === "pack") };
}

/** A centre closer than this to the business (in km) was never moved: the grid follows the business. */
const MOVED_KM = 0.05;

/**
 * A business's next scan starts on the grid its newest scan used: the same shape, size
 * and spacing, the same points switched off, and the same centre if it was moved off the
 * business (onto a town the business wants customers from, say). A grid left on the
 * business keeps following it, in case its location has changed since. `scans` is newest
 * first. Null when the business was never scanned.
 */
export function rememberedSetup(business: Pick<Business, "id">, scans: Scan[]): { grid: SetupGrid; depth: number; pack: boolean } | null {
  const last = scans.find((s) => s.business.id === business.id);
  if (!last) return null;
  const moved = distanceKm(last.grid.center, last.business) > MOVED_KM;
  return { grid: { ...last.grid, center: moved ? { ...last.grid.center } : null, disabled: [...last.grid.disabled] }, ...runSettings(last, scans) };
}
