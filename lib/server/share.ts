/**
 * Public share links. A token is the only credential (192 random bits, looked
 * up through a unique index), and it opens exactly one record. These lookups
 * are the only reads in the app that are not scoped by a signed-in workspace;
 * they return the record's workspace so its branding and plan (the free plan's
 * badge) can be shown with it, and nothing else about that workspace.
 *
 * No Next.js imports.
 */
import { sameVariant } from "../../tools/geogrid/scan";
import type { Scan } from "../../tools/geogrid/types";
import type { D1 } from "./d1";

export type ShareKind = "scan" | "audit" | "reviews" | "citations" | "prospect" | "business";

const TABLES: { kind: ShareKind; table: string }[] = [
  { kind: "scan", table: "scans" },
  { kind: "audit", table: "gbp_audits" },
  { kind: "prospect", table: "prospects" },
  { kind: "reviews", table: "review_runs" },
  { kind: "citations", table: "citation_runs" },
];

export interface Shared {
  kind: ShareKind;
  orgId: string;
  /** The record's stored JSON; for "business", the business key. */
  data: string;
}

/** The record a token opens, or null. Tables that don't exist yet are skipped. */
export async function sharedRecord(db: D1, token: string): Promise<Shared | null> {
  for (const { kind, table } of TABLES) {
    try {
      const row = await db.prepare(`SELECT data, org_id FROM ${table} WHERE share_token = ?1`).bind(token).first<{ data: string; org_id: string | null }>();
      if (row?.org_id) return { kind, orgId: row.org_id, data: row.data };
    } catch {
      // Table missing (migration not applied): nothing shared from it.
    }
  }
  try {
    const row = await db.prepare("SELECT business_key, org_id FROM business_shares WHERE share_token = ?1").bind(token).first<{ business_key: string; org_id: string }>();
    if (row) return { kind: "business", orgId: row.org_id, data: row.business_key };
  } catch {
    // Table missing (migration not applied).
  }
  return null;
}

/**
 * What a business link shows: the newest finished scan of each of the business's
 * keywords, of the same source and device as its newest scan overall, by keyword.
 */
export async function businessScans(db: D1, orgId: string, businessKey: string): Promise<Scan[]> {
  const { results } = await db.prepare("SELECT data FROM scans WHERE org_id = ?1 AND business_key = ?2 AND status != 'running' ORDER BY created_at DESC").bind(orgId, businessKey).all<{ data: string }>();
  const scans = (results ?? []).map((r) => JSON.parse(r.data) as Scan);
  if (!scans.length) return [];
  const like = scans[0];
  const latest = new Map<string, Scan>();
  for (const s of scans) {
    const cur = latest.get(s.keyword);
    if (!cur || (sameVariant(s, like) && !sameVariant(cur, like))) latest.set(s.keyword, s);
  }
  return [...latest.values()].sort((a, b) => a.keyword.localeCompare(b.keyword));
}
