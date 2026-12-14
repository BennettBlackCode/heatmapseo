/**
 * The white-label portal add-on's custom domain: one per workspace, e.g.
 * reports.agency.com, where each client's portal is https://reports.agency.com/<link>
 * with no HeatmapSEO name on it.
 *
 * Cloudflare for SaaS does the hard part. For each domain this makes, in the
 * heatmapseo.com zone:
 *   a custom hostname   Cloudflare checks the agency's CNAME and issues the SSL certificate (HTTP DV)
 *   a Worker route      <hostname>/* to this app, so only these hostnames reach it (no catch-all route)
 * The agency adds one DNS record: CNAME <hostname> → CF_SAAS_CNAME_TARGET (portals.heatmapseo.com,
 * the zone's fallback origin). Cloudflare charges $0.10/mo a hostname past the first 100.
 *
 *   CF_SAAS_TOKEN          secret; zone token: SSL and Certificates Write, Workers Routes Write, Zone Read
 *   CF_SAAS_ZONE_ID        the heatmapseo.com zone
 *   CF_SAAS_CNAME_TARGET   portals.heatmapseo.com
 *   CF_SAAS_WORKER         the Worker the routes point at (heatmapseo)
 *
 * No Next.js imports: tests load this, with `fetch` swapped out.
 */
import { billingOn } from "./billing-env";
import type { D1 } from "./d1";

export interface SaasEnv {
  CF_SAAS_TOKEN?: string;
  CF_SAAS_ZONE_ID?: string;
  CF_SAAS_CNAME_TARGET?: string;
  CF_SAAS_WORKER?: string;
}

export const saasReady = (env: SaasEnv) => !!(env.CF_SAAS_TOKEN && env.CF_SAAS_ZONE_ID && env.CF_SAAS_CNAME_TARGET && env.CF_SAAS_WORKER);

export type DomainStatus = "pending" | "active" | "error";

export interface PortalDomain {
  hostname: string;
  status: DomainStatus;
  /** What is holding it up, in plain words. Null when active. */
  detail: string | null;
  /** The record the agency adds at their DNS host. */
  dns: { type: "CNAME"; name: string; target: string };
  /** Where client links start: https://<hostname>. */
  base: string;
  createdAt: string;
}

interface Row {
  org_id: string;
  hostname: string;
  cf_hostname_id: string | null;
  cf_route_id: string | null;
  status: DomainStatus;
  detail: string | null;
  created_at: string;
  updated_at: string;
}

export class DomainInputError extends Error {}

/** Our own names: an agency can't claim them. */
const OURS = /(^|\.)heatmapseo\.(com|app|dev)$|(^|\.)workers\.dev$|(^|\.)localhost$/;
const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;

/**
 * A domain as typed ("https://Reports.Agency.com/", "reports.agency.com.") → "reports.agency.com".
 * It must be a subdomain (reports.agency.com, not agency.com): a bare domain can't point a CNAME.
 */
export function cleanHostname(input: unknown): string {
  if (typeof input !== "string") throw new DomainInputError("Send the domain as text, like reports.youragency.com.");
  const host = input
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, "")
    .replace(/[/?#].*$/, "")
    .replace(/:\d+$/, "")
    .replace(/\.$/, "");
  const labels = host.split(".");
  if (!host || host.length > 253 || labels.some((l) => !LABEL.test(l)) || !/[a-z]/.test(labels.at(-1) ?? "")) throw new DomainInputError(`"${input}" isn't a domain. Use one like reports.youragency.com.`);
  if (labels.length < 3) throw new DomainInputError(`Use a subdomain, like reports.${host}. A main domain like ${host} can't point to the portal.`);
  if (OURS.test(host)) throw new DomainInputError("Use a domain your agency owns.");
  return host;
}

const view = (r: Row, env: SaasEnv): PortalDomain => ({
  hostname: r.hostname,
  status: r.status,
  detail: r.status === "active" ? null : r.detail,
  dns: { type: "CNAME", name: r.hostname, target: env.CF_SAAS_CNAME_TARGET ?? "" },
  base: `https://${r.hostname}`,
  createdAt: r.created_at,
});

async function row(db: D1, orgId: string): Promise<Row | null> {
  try {
    return await db.prepare("SELECT * FROM portal_domains WHERE org_id = ?1").bind(orgId).first<Row>();
  } catch {
    return null; // Migration 0019 not applied: no domains.
  }
}

/** Whether the workspace pays for the add-on. A self-host (no billing) sells nothing, so there it is always on. */
export async function hasDomainAddon(db: D1, orgId: string): Promise<boolean> {
  if (!billingOn()) return true;
  try {
    return !!(await db.prepare("SELECT portal_domain_addon FROM organization WHERE id = ?1").bind(orgId).first<{ portal_domain_addon: number }>())?.portal_domain_addon;
  } catch {
    return false;
  }
}

/** The host client links use: the workspace's domain once it is live and paid for, else null (links stay on the app). */
export async function liveDomain(db: D1, orgId: string): Promise<string | null> {
  const r = await row(db, orgId);
  return r?.status === "active" && (await hasDomainAddon(db, orgId)) ? r.hostname : null;
}

/** The workspace a custom domain belongs to, when it is live and paid for. For serving portals on it. */
export async function domainOwner(db: D1, hostname: string): Promise<string | null> {
  try {
    const r = await db
      .prepare("SELECT d.org_id FROM portal_domains d JOIN organization o ON o.id = d.org_id WHERE d.hostname = ?1 AND d.status = 'active' AND (o.portal_domain_addon = 1 OR ?2 = 0)")
      .bind(hostname.toLowerCase(), billingOn() ? 1 : 0)
      .first<{ org_id: string }>();
    return r?.org_id ?? null;
  } catch {
    return null;
  }
}

/* ───────────── Cloudflare ───────────── */

interface CfHostname {
  id: string;
  hostname: string;
  status: string;
  ssl?: { status?: string; validation_errors?: { message?: string }[] };
  verification_errors?: string[];
}

async function cf<T>(env: SaasEnv, method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`https://api.cloudflare.com/client/v4/zones/${env.CF_SAAS_ZONE_ID}${path}`, {
    method,
    headers: { Authorization: `Bearer ${env.CF_SAAS_TOKEN}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as { success?: boolean; result?: T; errors?: { code?: number; message?: string }[] };
  if (!res.ok || !data.success) {
    const err = new Error(data.errors?.map((e) => e.message).join("; ") || `Cloudflare answered ${res.status}`) as Error & { code?: number; status?: number };
    err.code = data.errors?.[0]?.code;
    err.status = res.status;
    throw err;
  }
  return data.result as T;
}

/** Cloudflare's state in our words. */
function statusOf(h: CfHostname, target: string): { status: DomainStatus; detail: string | null } {
  if (h.status === "active" && h.ssl?.status === "active") return { status: "active", detail: null };
  const errors = [...(h.verification_errors ?? []), ...(h.ssl?.validation_errors ?? []).map((e) => e.message ?? "")].filter(Boolean);
  if (/CNAME|not (?:yet )?point|could not be found|NXDOMAIN/i.test(errors.join(" ")) || h.status === "pending")
    return { status: "pending", detail: `Waiting for the DNS record: CNAME ${h.hostname} → ${target}. It can take a few minutes after you add it, sometimes up to an hour.` };
  if (h.status === "blocked" || h.status === "moved" || h.status === "deleted") return { status: "error", detail: `Cloudflare says this domain is ${h.status}. Remove it and add it again, or use another one.` };
  if (/CAA/i.test(errors.join(" "))) return { status: "error", detail: "A CAA record on your domain blocks the SSL certificate. Allow letsencrypt.org and pki.goog, or remove the CAA record." };
  return { status: "pending", detail: "Setting up the SSL certificate. This takes a few minutes." };
}

async function save(db: D1, r: Row) {
  await db
    .prepare(
      `INSERT INTO portal_domains (org_id, hostname, cf_hostname_id, cf_route_id, status, detail, created_at, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
       ON CONFLICT(org_id) DO UPDATE SET hostname = ?2, cf_hostname_id = ?3, cf_route_id = ?4, status = ?5, detail = ?6, updated_at = ?8`,
    )
    .bind(r.org_id, r.hostname, r.cf_hostname_id, r.cf_route_id, r.status, r.detail, r.created_at, r.updated_at)
    .run();
}

/** Takes the domain's hostname and route off Cloudflare. Already gone is fine. */
async function release(env: SaasEnv, r: Pick<Row, "cf_hostname_id" | "cf_route_id">) {
  const gone = (e: unknown) => {
    if ((e as { status?: number }).status !== 404) throw e;
  };
  if (r.cf_route_id) await cf(env, "DELETE", `/workers/routes/${r.cf_route_id}`).catch(gone);
  if (r.cf_hostname_id) await cf(env, "DELETE", `/custom_hostnames/${r.cf_hostname_id}`).catch(gone);
}

/** The workspace's domain, with Cloudflare asked again while it isn't live yet. Null when it has none. */
export async function getDomain(db: D1, env: SaasEnv, orgId: string, now = new Date().toISOString()): Promise<PortalDomain | null> {
  const r = await row(db, orgId);
  if (!r) return null;
  if (r.status === "active" || !r.cf_hostname_id || !saasReady(env)) return view(r, env);
  try {
    const h = await cf<CfHostname>(env, "GET", `/custom_hostnames/${r.cf_hostname_id}`);
    const next = { ...r, ...statusOf(h, env.CF_SAAS_CNAME_TARGET!), updated_at: now };
    if (next.status !== r.status || next.detail !== r.detail) await save(db, next);
    return view(next, env);
  } catch (e) {
    if ((e as { status?: number }).status === 404) {
      const next = { ...r, status: "error" as const, detail: "Cloudflare no longer has this domain. Remove it and add it again.", updated_at: now };
      await save(db, next);
      return view(next, env);
    }
    return view(r, env); // Cloudflare unreachable: show what we last knew.
  }
}

/**
 * Sets the workspace's domain. The same domain again just re-checks it; a different one
 * replaces the old (its hostname and route are taken off Cloudflare). Needs the add-on.
 */
export async function setDomain(db: D1, env: SaasEnv, orgId: string, input: unknown, now = new Date().toISOString()): Promise<PortalDomain> {
  const hostname = cleanHostname(input);
  if (!saasReady(env)) throw new DomainInputError("Custom domains aren't set up on this server.");
  if (!(await hasDomainAddon(db, orgId))) throw new DomainInputError("A custom domain is part of the White-label portal add-on ($20/mo). Add it in Settings → Billing first.");
  const current = await row(db, orgId);
  if (current?.hostname === hostname) {
    if (current.cf_hostname_id) await cf(env, "PATCH", `/custom_hostnames/${current.cf_hostname_id}`, { ssl: { method: "http", type: "dv" } }).catch(() => {});
    return (await getDomain(db, env, orgId, now))!;
  }
  const taken = await db.prepare("SELECT org_id FROM portal_domains WHERE hostname = ?1").bind(hostname).first<{ org_id: string }>();
  if (taken) throw new DomainInputError(`${hostname} is already used by another workspace.`);

  let h: CfHostname;
  try {
    h = await cf<CfHostname>(env, "POST", "/custom_hostnames", { hostname, ssl: { method: "http", type: "dv" } });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    if (/already exists|duplicate/i.test(msg)) throw new DomainInputError(`${hostname} is already set up somewhere on Cloudflare for SaaS. Remove it there, or use another subdomain.`);
    throw e;
  }
  let routeId: string | null = null;
  try {
    routeId = (await cf<{ id: string }>(env, "POST", "/workers/routes", { pattern: `${hostname}/*`, script: env.CF_SAAS_WORKER })).id;
  } catch (e) {
    await cf(env, "DELETE", `/custom_hostnames/${h.id}`).catch(() => {});
    throw e;
  }
  if (current) await release(env, current).catch((e) => console.warn("[domains] release", e));
  const next: Row = { org_id: orgId, hostname, cf_hostname_id: h.id, cf_route_id: routeId, ...statusOf(h, env.CF_SAAS_CNAME_TARGET!), created_at: now, updated_at: now };
  await save(db, next);
  return view(next, env);
}

/** Removes the workspace's domain. Client links go back to the app's address. */
export async function removeDomain(db: D1, env: SaasEnv, orgId: string): Promise<void> {
  const r = await row(db, orgId);
  if (!r) return;
  if (saasReady(env)) await release(env, r);
  await db.prepare("DELETE FROM portal_domains WHERE org_id = ?1").bind(orgId).run();
}
