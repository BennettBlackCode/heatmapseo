/**
 * Prospect reports in D1 (migration 0009). Plain functions over a D1 handle,
 * with no Next.js imports, so the routes, the share page and the tests share them.
 */
import { cleanBusiness } from "../clients/types";
import type { Audit } from "../../tools/gbp-audit/types";
import type { Scan } from "../../tools/geogrid/types";
import { MAX_KEYWORDS, type Prospect, type ProspectBundle } from "../../tools/prospects/types";
import type { D1 } from "./d1";

const ID = /^[A-Za-z0-9_-]{1,64}$/;

export class ProspectInputError extends Error {}

interface Row {
  data: string;
  share_token: string | null;
}

const toProspect = (r: Row): Prospect => ({ ...(JSON.parse(r.data) as Prospect), shareToken: r.share_token });

/** Is the prospects table there? */
export async function hasProspects(db: D1): Promise<boolean> {
  try {
    await db.prepare("SELECT 1 FROM prospects LIMIT 1").first();
    return true;
  } catch {
    return false;
  }
}

export async function listProspects(db: D1, orgId: string): Promise<Prospect[]> {
  const { results } = await db.prepare("SELECT data, share_token FROM prospects WHERE org_id = ?1 ORDER BY created_at DESC LIMIT 500").bind(orgId).all<Row>();
  return results.map(toProspect);
}

export async function getProspect(db: D1, orgId: string, id: string): Promise<Prospect | null> {
  if (!ID.test(id)) return null;
  const row = await db.prepare("SELECT data, share_token FROM prospects WHERE id = ?1 AND org_id = ?2").bind(id, orgId).first<Row>();
  return row ? toProspect(row) : null;
}

/** The report a share link points at, and the workspace it belongs to. Public: the token is the credential. */
export async function prospectByToken(db: D1, token: string): Promise<(Prospect & { orgId: string }) | null> {
  try {
    const row = await db.prepare("SELECT data, share_token, org_id FROM prospects WHERE share_token = ?1").bind(token).first<Row & { org_id: string }>();
    return row ? { ...toProspect(row), orgId: row.org_id } : null;
  } catch {
    return null;
  }
}

const newId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 12);

/**
 * Record a report for scans (and an audit) that were already started through
 * their own routes. Nothing here spends money: it only checks they exist.
 */
export async function createProspect(db: D1, orgId: string, body: { business?: unknown; keywords?: unknown; scanIds?: unknown; auditId?: unknown }, now = new Date().toISOString()): Promise<Prospect> {
  const business = cleanBusiness(body.business);
  if (!business) throw new ProspectInputError("`business` must be a business with an id, a name, lat and lng.");
  const keywords = Array.isArray(body.keywords) ? body.keywords.filter((k): k is string => typeof k === "string").map((k) => k.trim().toLowerCase().slice(0, 200)).filter(Boolean) : [];
  if (!keywords.length || keywords.length > MAX_KEYWORDS) throw new ProspectInputError(`Send 1 to ${MAX_KEYWORDS} keywords.`);
  const scanIds = Array.isArray(body.scanIds) ? body.scanIds.filter((s): s is string => typeof s === "string" && ID.test(s)) : [];
  if (scanIds.length !== keywords.length) throw new ProspectInputError("Send one scan id per keyword.");
  const auditId = typeof body.auditId === "string" && ID.test(body.auditId) ? body.auditId : null;

  const { results } = await db.prepare("SELECT id, json_extract(summary, '$.provider') AS provider FROM scans WHERE org_id = ?2 AND id IN (SELECT value FROM json_each(?1))").bind(JSON.stringify(scanIds), orgId).all<{ id: string; provider: string }>();
  if (results.length !== scanIds.length) throw new ProspectInputError("One of those scans doesn't exist.");
  const prospect: Prospect = { id: newId(), createdAt: now, business, keywords, scanIds, auditId, provider: results.every((r) => r.provider === "mock") ? "mock" : "dataforseo" };
  if (auditId && !(await db.prepare("SELECT 1 FROM gbp_audits WHERE id = ?1 AND org_id = ?2").bind(auditId, orgId).first())) throw new ProspectInputError("That audit doesn't exist.");
  await db.prepare("INSERT INTO prospects (id, created_at, business_key, data, org_id) VALUES (?1, ?2, ?3, ?4, ?5)").bind(prospect.id, now, business.id, JSON.stringify(prospect), orgId).run();
  return { ...prospect, shareToken: null };
}

/** Removes the report only. Its scans and audit stay (and stay in the spend ledger). */
export async function deleteProspect(db: D1, orgId: string, id: string) {
  await db.prepare("DELETE FROM prospects WHERE id = ?1 AND org_id = ?2").bind(id, orgId).run();
}

/** Turn the public link on. Keeps an existing token, so a link that's out never changes. */
export async function shareProspect(db: D1, orgId: string, id: string, token: string): Promise<string | null> {
  await db.prepare("UPDATE prospects SET share_token = ?1 WHERE id = ?2 AND org_id = ?3 AND share_token IS NULL").bind(token, id, orgId).run();
  const row = await db.prepare("SELECT share_token FROM prospects WHERE id = ?1 AND org_id = ?2").bind(id, orgId).first<{ share_token: string | null }>();
  return row?.share_token ?? null;
}

export async function unshareProspect(db: D1, orgId: string, id: string) {
  await db.prepare("UPDATE prospects SET share_token = NULL WHERE id = ?1 AND org_id = ?2").bind(id, orgId).run();
}

/**
 * The report with its scans and audit. `forPublic` strips what a share link
 * must not show: ids, cost, schedule and the share token itself.
 */
export async function prospectBundle(db: D1, orgId: string, prospect: Prospect, forPublic = false): Promise<ProspectBundle> {
  const { results } = await db.prepare("SELECT id, data FROM scans WHERE org_id = ?2 AND id IN (SELECT value FROM json_each(?1))").bind(JSON.stringify(prospect.scanIds), orgId).all<{ id: string; data: string }>();
  const byId = new Map(results.map((r) => [r.id, JSON.parse(r.data) as Scan]));
  let scans = prospect.scanIds.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));
  let audit: Audit | null = null;
  if (prospect.auditId) {
    try {
      const row = await db.prepare("SELECT data FROM gbp_audits WHERE id = ?1 AND org_id = ?2").bind(prospect.auditId, orgId).first<{ data: string }>();
      audit = row ? (JSON.parse(row.data) as Audit) : null;
    } catch {
      audit = null;
    }
  }
  if (!forPublic) return { prospect, scans, audit };
  // Public: nothing that identifies the workspace or its other records.
  scans = scans.map((s, i) => ({ ...s, id: `shared-${i}`, runId: "shared", cost: 0, costSource: undefined, schedule: "once", shareToken: undefined }));
  if (audit) audit = { ...audit, id: "shared", cost: 0, costLines: [], notes: [], shareToken: undefined };
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { orgId: _owner, ...visible } = prospect as Prospect & { orgId?: string };
  return { prospect: { ...visible, id: "shared", scanIds: [], auditId: null, shareToken: undefined }, scans, audit };
}
