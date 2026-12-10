/**
 * D1 types and the scan write, with no Next.js or OpenNext imports: the cron
 * scheduler is bundled straight into the Worker entry and shares this file.
 */
import { toSummary } from "../../tools/geogrid/scan";
import type { Scan } from "../../tools/geogrid/types";

/** The slice of Cloudflare D1 we use, typed here so the app needs no Workers type package. */
export interface D1Statement {
  bind(...values: unknown[]): D1Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta?: { changes?: number } }>;
}
export interface D1 {
  prepare(sql: string): D1Statement;
  /** Runs the statements in one transaction. */
  batch(statements: D1Statement[]): Promise<unknown[]>;
}

/**
 * Create or replace a workspace's scan. The share token lives in its own column
 * and is never touched here. A scan id that belongs to another workspace is
 * left alone: the update only applies where the workspace matches.
 */
export function scanUpsert(db: D1, orgId: string, scan: Scan, now = new Date().toISOString()): D1Statement {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { shareToken, lite, ...clean } = scan;
  return db
    .prepare(
      `INSERT INTO scans (id, run_id, created_at, updated_at, business_key, keyword, status, summary, data, org_id)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
       ON CONFLICT(id) DO UPDATE SET run_id = ?2, updated_at = ?4, business_key = ?5, keyword = ?6, status = ?7, summary = ?8, data = ?9 WHERE scans.org_id = ?10`,
    )
    .bind(clean.id, String(clean.runId ?? clean.id), clean.createdAt, now, clean.business.id, clean.keyword, String(clean.status), JSON.stringify(toSummary(clean)), JSON.stringify(clean), orgId);
}
