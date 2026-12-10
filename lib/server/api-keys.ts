/**
 * API keys for the MCP endpoint.
 *
 * A key is "hs_" + 32 random bytes (256 bits) in base64url ("ol_" for keys made
 * before the rename, which keep working). Only its SHA-256 is stored, so the
 * key itself is shown once, when it is made, and can't be read back out of the
 * database. Revoking a key deletes its row. A key belongs to the workspace that
 * made it, and MCP calls made with it act as that workspace.
 *
 * No Next.js imports: the Worker entry checks a key's shape with KEY_SHAPE.
 */
import type { D1 } from "./d1";
import { randomToken, sha256Hex } from "./secrets";

export const KEY_PREFIX = "hs_";
/** "hs_" (or the older "ol_") + 43 base64url characters. Anything else is turned away before the database is asked. */
export const KEY_SHAPE = /^(?:hs|ol)_[A-Za-z0-9_-]{43}$/;
export const MAX_KEYS = 50;

export interface ApiKeyInfo {
  id: string;
  name: string;
  /** The first characters of the key, to tell keys apart in a list. */
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
}

interface Row {
  id: string;
  name: string;
  prefix: string;
  created_at: string;
  last_used_at: string | null;
}

const COLUMNS = "id, name, prefix, created_at, last_used_at";
const info = (r: Row): ApiKeyInfo => ({ id: r.id, name: r.name, prefix: r.prefix, createdAt: r.created_at, lastUsedAt: r.last_used_at });

/** The key a request carries: `Authorization: Bearer <key>`, or `?key=<key>` for clients that can't set a header. */
export function keyFromRequest(request: Request): string | null {
  const header = request.headers.get("Authorization") ?? "";
  const bearer = /^Bearer\s+(\S+)\s*$/i.exec(header)?.[1];
  const key = bearer ?? new URL(request.url).searchParams.get("key");
  return key && KEY_SHAPE.test(key) ? key : null;
}

export async function listApiKeys(db: D1, orgId: string): Promise<ApiKeyInfo[]> {
  return (await db.prepare(`SELECT ${COLUMNS} FROM api_keys WHERE org_id = ?1 ORDER BY created_at DESC`).bind(orgId).all<Row>()).results.map(info);
}

/** Make a key for a workspace. `key` is the only copy of the secret there will ever be. */
export async function createApiKey(db: D1, orgId: string, name: string, now = new Date().toISOString()): Promise<{ key: string; info: ApiKeyInfo }> {
  const key = KEY_PREFIX + randomToken(32);
  const row: Row = { id: crypto.randomUUID().replace(/-/g, "").slice(0, 12), name: name.trim().slice(0, 60) || "Agent", prefix: key.slice(0, 9), created_at: now, last_used_at: null };
  await db.prepare("INSERT INTO api_keys (id, org_id, name, prefix, hash, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)").bind(row.id, orgId, row.name, row.prefix, await sha256Hex(key), now).run();
  return { key, info: info(row) };
}

export async function revokeApiKey(db: D1, orgId: string, id: string) {
  const res = await db.prepare("DELETE FROM api_keys WHERE id = ?1 AND org_id = ?2").bind(id, orgId).run();
  return !!res.meta?.changes;
}

/** The key's row and its workspace when it is valid, in one statement that also stamps when it was last used. Null otherwise. */
export async function verifyApiKey(db: D1, key: string | null, now = new Date().toISOString()): Promise<(ApiKeyInfo & { orgId: string }) | null> {
  if (!key || !KEY_SHAPE.test(key)) return null;
  const row = await db.prepare(`UPDATE api_keys SET last_used_at = ?1 WHERE hash = ?2 AND org_id IS NOT NULL RETURNING ${COLUMNS}, org_id`).bind(now, await sha256Hex(key)).first<Row & { org_id: string }>();
  return row ? { ...info(row), orgId: row.org_id } : null;
}
