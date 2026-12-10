/**
 * Settings kept in D1, one set per workspace (migrations 0005, 0011): the
 * workspace's provider keys, its monthly spend cap, the demo-data switch and
 * its branding.
 *
 * Provider keys are stored sealed (see ./secrets.ts) with HEATMAPSEO_SECRET and
 * never leave the server. They are read per request for the workspace making
 * it (./tenant.ts workspaceCreds), so two workspaces in one isolate never see
 * each other's keys. The environment's DATAFORSEO_* keys are the platform's,
 * used only for free-plan scans.
 *
 * No Next.js or OpenNext imports: the Worker entry and the cron scheduler load this.
 */
import type { D1 } from "./d1";
import { seal, unseal, usableSecret } from "./secrets";

/** What a sealed row holds, by the name of the matching environment variable. */
export type StoredName = "DATAFORSEO_LOGIN" | "DATAFORSEO_PASSWORD" | "GOOGLE_PLACES_API_KEY";

/** Sealed rows, and the variable each one stands in for. */
export const SECRET_ROWS = { dataforseo_login: "DATAFORSEO_LOGIN", dataforseo_password: "DATAFORSEO_PASSWORD", google_places_key: "GOOGLE_PLACES_API_KEY" } as const;
export type SecretRow = keyof typeof SECRET_ROWS;
export const CAP_ROW = "spend_cap_usd";
export const DEMO_ROW = "demo";
/** Admin-set: replaces the free plan's platform spend ceiling for this workspace ("none" lifts it). Not editable in the app. */
export const CEILING_ROW = "platform_ceiling_usd";

export interface Stored {
  values: Partial<Record<StoredName, string>>;
  /** Sealed rows that exist but can't be read: HEATMAPSEO_SECRET is missing or has changed. */
  unreadable: SecretRow[];
  /** Monthly spend cap in USD, or null for none. */
  capUsd: number | null;
  /** The demo-data switch on the Settings page. */
  demo: boolean;
  /** False when the settings table isn't there (migration 0005 not applied). */
  ready: boolean;
}

const EMPTY: Stored = { values: {}, unreadable: [], capUsd: null, demo: false, ready: false };

export function parseCap(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** Read and decrypt a workspace's settings. Never throws: a missing table reads as no settings. */
export async function loadStored(db: D1 | null | undefined, orgId: string, secret: string | undefined): Promise<Stored> {
  if (!db) return EMPTY;
  let rows: { key: string; value: string; secret: number }[];
  try {
    rows = (await db.prepare("SELECT key, value, secret FROM settings WHERE org_id = ?1").bind(orgId).all<{ key: string; value: string; secret: number }>()).results;
  } catch {
    return EMPTY;
  }
  const out: Stored = { values: {}, unreadable: [], capUsd: null, demo: false, ready: true };
  for (const row of rows) {
    if (row.key === CAP_ROW) out.capUsd = parseCap(row.value);
    else if (row.key === DEMO_ROW) out.demo = row.value === "1";
    else if (row.key in SECRET_ROWS) {
      const name = row.key as SecretRow;
      const plain = usableSecret(secret) ? await unseal(secret, name, row.value) : null;
      if (plain) out.values[SECRET_ROWS[name]] = plain;
      else out.unreadable.push(name);
    }
  }
  return out;
}

/* ───────────── Writes ───────────── */

/**
 * Statement that seals `value` into one of a workspace's secret rows. Throws
 * without a usable HEATMAPSEO_SECRET. The row's name is bound into the
 * ciphertext (not the workspace), so keys sealed before accounts still open.
 */
export async function sealStatement(db: D1, orgId: string, secret: string | undefined, row: SecretRow, value: string, now = new Date().toISOString()) {
  if (!usableSecret(secret)) throw new Error("HEATMAPSEO_SECRET is not set");
  return db.prepare("INSERT INTO settings (org_id, key, value, secret, updated_at) VALUES (?1, ?2, ?3, 1, ?4) ON CONFLICT(org_id, key) DO UPDATE SET value = ?3, secret = 1, updated_at = ?4").bind(orgId, row, await seal(secret, row, value), now);
}

export function putSetting(db: D1, orgId: string, key: string, value: string, now = new Date().toISOString()) {
  return db.prepare("INSERT INTO settings (org_id, key, value, secret, updated_at) VALUES (?1, ?2, ?3, 0, ?4) ON CONFLICT(org_id, key) DO UPDATE SET value = ?3, secret = 0, updated_at = ?4").bind(orgId, key, value, now);
}

export function deleteSettings(db: D1, orgId: string, keys: string[]) {
  return db.prepare("DELETE FROM settings WHERE org_id = ?1 AND key IN (SELECT value FROM json_each(?2))").bind(orgId, JSON.stringify(keys));
}

/* ───────────── What the browser is allowed to see of a secret ───────────── */

/** "ben•••@example.com", or the first two characters of anything that isn't an email. */
export function maskLogin(login: string) {
  const at = login.lastIndexOf("@");
  const name = at > 0 ? login.slice(0, at) : login;
  return `${name.slice(0, Math.min(3, Math.max(1, name.length - 1)))}•••${at > 0 ? login.slice(at) : ""}`;
}

/** "AIza••••••••wxyz": enough to tell two keys apart, not enough to use. */
export function maskKey(key: string) {
  return key.length < 12 ? "••••••••" : `${key.slice(0, 4)}••••••••${key.slice(-4)}`;
}
