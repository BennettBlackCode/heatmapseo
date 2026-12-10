import { getCloudflareContext } from "@opennextjs/cloudflare";
import { toSummary } from "@/tools/gbp-audit/report";
import type { Audit } from "@/tools/gbp-audit/types";
import type { D1 } from "./db";

let ready = false;

/**
 * The audits table, or null when this deployment has no database or migration
 * 0003 hasn't been applied. Callers then keep audits in the browser instead, so
 * a missing table never breaks the tool.
 */
export async function getAuditDb(): Promise<D1 | null> {
  let db: D1 | undefined;
  try {
    db = (getCloudflareContext().env as unknown as { DB?: D1 }).DB;
  } catch {
    return null;
  }
  if (!db) return null;
  if (!ready) {
    try {
      await db.prepare("SELECT 1 FROM gbp_audits LIMIT 1").first();
      ready = true;
    } catch {
      console.warn("[storage] D1 is bound but the gbp_audits table is missing. Run: wrangler d1 migrations apply DB");
      return null;
    }
  }
  return db;
}

/** Create or replace an audit. The share token lives in its own column and is never touched here. */
export async function saveAudit(db: D1, orgId: string, audit: Audit) {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { shareToken, ...clean } = audit;
  await db
    .prepare(
      `INSERT INTO gbp_audits (id, created_at, business_key, score, cost, summary, data, org_id)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
       ON CONFLICT(id) DO UPDATE SET score = ?4, cost = ?5, summary = ?6, data = ?7 WHERE gbp_audits.org_id = ?8`,
    )
    .bind(clean.id, clean.createdAt, clean.business.id, clean.score, clean.cost, JSON.stringify(toSummary(clean)), JSON.stringify(clean), orgId)
    .run();
}
