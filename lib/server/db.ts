import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { D1 } from "./d1";

export type { D1, D1Statement } from "./d1";

let ready = false;

/**
 * The scans database, or null when this deployment has none (no `DB` binding,
 * or the migration hasn't been applied yet). Callers fall back to browser
 * storage in that case, so a missing table never breaks the app.
 */
export async function getDb(): Promise<D1 | null> {
  let db: D1 | undefined;
  try {
    db = (getCloudflareContext().env as unknown as { DB?: D1 }).DB;
  } catch {
    return null;
  }
  if (!db) return null;
  if (!ready) {
    try {
      await db.prepare("SELECT 1 FROM scans LIMIT 1").first();
      ready = true;
    } catch {
      console.warn("[storage] D1 is bound but the scans table is missing. Run: wrangler d1 migrations apply DB");
      return null;
    }
  }
  return db;
}

export const SCAN_ID = /^[A-Za-z0-9_-]{1,64}$/;
/** 24 random bytes, base64url: 192 bits, 32 characters. */
export const SHARE_TOKEN = /^[A-Za-z0-9_-]{32}$/;

export function newShareToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export const noStore = { "Cache-Control": "no-store" };
export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => Response.json(body, { status, headers: { ...noStore, ...headers } });
