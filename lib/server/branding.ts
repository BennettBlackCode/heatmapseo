/**
 * Branding lives in the settings table (migrations 0005, 0011) as one plain row per workspace,
 * `branding`, holding the JSON. Plain functions over a D1 handle, with no
 * Next.js imports, so the routes, the share page and the tests share them.
 */
import { cleanBranding, EMPTY_BRANDING, type Branding } from "../branding/types";
import type { D1 } from "./d1";

export const BRANDING_ROW = "branding";

/** A workspace's saved branding, or none. Never throws: a missing table reads as no branding. */
export async function readBranding(db: D1 | null | undefined, orgId: string): Promise<Branding> {
  if (!db) return EMPTY_BRANDING;
  try {
    const row = await db.prepare("SELECT value FROM settings WHERE org_id = ?1 AND key = ?2").bind(orgId, BRANDING_ROW).first<{ value: string }>();
    return row ? cleanBranding(JSON.parse(row.value)) : EMPTY_BRANDING;
  } catch {
    return EMPTY_BRANDING;
  }
}

/** Validate and save. Throws BrandingInputError on a bad logo, colour or link. */
export async function saveBranding(db: D1, orgId: string, input: unknown, now = new Date().toISOString()): Promise<Branding> {
  const branding = cleanBranding(input, true);
  await db
    .prepare("INSERT INTO settings (org_id, key, value, secret, updated_at) VALUES (?1, ?2, ?3, 0, ?4) ON CONFLICT(org_id, key) DO UPDATE SET value = ?3, secret = 0, updated_at = ?4")
    .bind(orgId, BRANDING_ROW, JSON.stringify(branding), now)
    .run();
  return branding;
}
