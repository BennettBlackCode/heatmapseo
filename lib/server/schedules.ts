import { nextRunAfter } from "@/tools/geogrid/schedule";
import { parseSources } from "@/tools/geogrid/scan";
import type { Business, Device, GridSpec, RepeatRule, ScanSchedule, ScanSource } from "@/tools/geogrid/types";
import { getDb, type D1 } from "./db";

let ready = false;

/**
 * The database, when it also has the schedules tables (migration 0002).
 * Null otherwise, and the app simply offers no repeating scans.
 */
export async function getScheduleDb(): Promise<D1 | null> {
  const db = await getDb();
  if (!db) return null;
  if (!ready) {
    try {
      await db.prepare("SELECT 1 FROM schedules LIMIT 1").first();
      ready = true;
    } catch {
      console.warn("[schedules] The schedules table is missing. Run: wrangler d1 migrations apply DB");
      return null;
    }
  }
  return db;
}

export interface ScheduleRow {
  id: string;
  business_key: string;
  keyword: string;
  rule: string;
  tz: string;
  next_run_at: number;
  active: number;
  last_scan_id: string | null;
  sources: string;
  device: string;
}

export const SCHEDULE_COLUMNS = "id, business_key, keyword, rule, tz, next_run_at, active, last_scan_id, sources, device";

export function toSchedule(row: ScheduleRow): ScanSchedule {
  return {
    id: row.id,
    businessId: row.business_key,
    keyword: row.keyword,
    rule: { ...(JSON.parse(row.rule) as RepeatRule), tz: row.tz },
    nextRunAt: new Date(row.next_run_at * 1000).toISOString(),
    active: !!row.active,
    lastScanId: row.last_scan_id,
    sources: parseSources(row.sources ? JSON.parse(row.sources) : "maps"),
    device: row.device === "mobile" ? "mobile" : "desktop",
  };
}

/** A workspace's repeat rules, newest first. */
export async function listSchedules(db: D1, orgId: string): Promise<ScanSchedule[]> {
  const { results } = await db.prepare(`SELECT ${SCHEDULE_COLUMNS} FROM schedules WHERE org_id = ?1 ORDER BY created_at DESC LIMIT 1000`).bind(orgId).all<ScheduleRow>();
  return results.map(toSchedule);
}

/* ───────────── Writes, shared by the schedules routes and the MCP tools ───────────── */

export interface ScheduleInput {
  business: Business;
  keyword: string;
  grid: GridSpec;
  depth: number;
  zoom: number;
  /** Already validated with isRepeatRule. */
  rule: RepeatRule;
  /** IANA zone the rule's date and time are in. */
  tz: string;
  /** The scan that counts as this rule's first run, when there is one. */
  scanId?: string | null;
  /** One scan per source on every run. Default: Google Maps. */
  sources?: ScanSource[];
  device?: Device;
}

/**
 * Make a business + keyword repeat, or change how it repeats: there is one rule
 * per business + keyword. The cron trigger makes the runs.
 */
export async function saveSchedule(db: D1, orgId: string, input: ScheduleInput, now = new Date()): Promise<ScanSchedule | null> {
  const id = crypto.randomUUID().replace(/-/g, "").slice(0, 10);
  const stored = { every: input.rule.every, unit: input.rule.unit, start: input.rule.start, time: input.rule.time };
  // "Open now" is true of the moment the business was picked, not of later runs.
  const place = { ...input.business, openNow: undefined };
  const row = await db
    .prepare(
      `INSERT INTO schedules (id, business_key, keyword, business, grid, depth, zoom, rule, tz, next_run_at, active, last_scan_id, created_at, updated_at, sources, device, org_id)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 1, ?11, ?12, ?12, ?13, ?14, ?15)
       ON CONFLICT(org_id, business_key, keyword) DO UPDATE SET business = ?4, grid = ?5, depth = ?6, zoom = ?7, rule = ?8, tz = ?9, next_run_at = ?10, active = 1, last_scan_id = COALESCE(?11, last_scan_id), updated_at = ?12, sources = ?13, device = ?14
       RETURNING ${SCHEDULE_COLUMNS}`,
    )
    .bind(id, input.business.id, input.keyword, JSON.stringify(place), JSON.stringify(input.grid), input.depth, input.zoom, JSON.stringify(stored), input.tz, Math.floor(nextRunAfter(stored, input.tz, now.getTime()) / 1000), input.scanId ?? null, now.toISOString(), JSON.stringify(parseSources(input.sources)), input.device === "mobile" ? "mobile" : "desktop", orgId)
    .first<ScheduleRow>();
  return row ? toSchedule(row) : null;
}

/** Pause or resume. Resuming picks the next run from now, so nothing missed is made up. Null when there is no such rule. */
export async function setScheduleActive(db: D1, orgId: string, id: string, active: boolean, now = new Date()): Promise<ScanSchedule | null> {
  const current = await db.prepare("SELECT rule, tz FROM schedules WHERE id = ?1 AND org_id = ?2").bind(id, orgId).first<{ rule: string; tz: string }>();
  if (!current) return null;
  const next = Math.floor(nextRunAfter(JSON.parse(current.rule) as RepeatRule, current.tz, now.getTime()) / 1000);
  const row = await db
    .prepare(`UPDATE schedules SET active = ?1, next_run_at = ?2, updated_at = ?3 WHERE id = ?4 AND org_id = ?5 RETURNING ${SCHEDULE_COLUMNS}`)
    .bind(active ? 1 : 0, next, now.toISOString(), id, orgId)
    .first<ScheduleRow>();
  return row ? toSchedule(row) : null;
}

/** Stop repeating. Scans already made stay, and a run that is being collected still finishes. */
export async function deleteSchedule(db: D1, orgId: string, id: string) {
  const res = await db.prepare("DELETE FROM schedules WHERE id = ?1 AND org_id = ?2").bind(id, orgId).run();
  return !!res.meta?.changes;
}
