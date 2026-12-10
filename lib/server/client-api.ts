/**
 * Clients as the REST API and the MCP tools give them: the client, plus its
 * portal (on or off, its link, what it shows). Both doors share these, so an
 * agent and a script see the same thing.
 *
 * A new client's portal is on from the start: adding a client makes its link.
 * Links are on the workspace's own domain (https://reports.agency.com/<token>)
 * once the white-label add-on's domain is live, else on the app (/share/<token>).
 */
import type { PortalSettings } from "../clients/portal";
import type { Client } from "../clients/types";
import { addClient } from "./clients";
import { newShareToken, type D1 } from "./db";
import { ensureToken, portalState, rotateToken, updatePortal, type PortalState } from "./portal";
import { liveDomain } from "./portal-domains";

export interface PortalView {
  /** On: the link works and shows the report. */
  on: boolean;
  /** The link to send the client. Null only for an old client whose portal was never turned on. */
  url: string | null;
  settings: PortalSettings;
  /** The client's keywords with scans, for `settings.hiddenKeywords`. */
  keywords: string[];
}

/** Where the workspace's client links start: its live custom domain, or the app's /share. */
export async function linkBase(db: D1, orgId: string, origin: string): Promise<string> {
  const host = await liveDomain(db, orgId);
  return host ? `https://${host}` : `${origin}/share`;
}

export const portalUrl = (base: string, token: string | null) => (token ? `${base}/${token}` : null);

export const portalView = (s: PortalState, base: string): PortalView => ({ on: s.on, url: portalUrl(base, s.token), settings: s.settings, keywords: s.keywords });

export async function clientPortal(db: D1, orgId: string, id: string, origin: string): Promise<PortalView> {
  const [state, base] = await Promise.all([portalState(db, orgId, id), linkBase(db, orgId, origin)]);
  return portalView(state, base);
}

/** Adds the client and, when it is new, turns its portal on (makes its link). */
export async function addClientWithPortal(db: D1, orgId: string, body: Record<string, unknown>, origin: string): Promise<{ client: Client; created: boolean; portal: PortalView }> {
  const { client, created } = await addClient(db, orgId, body);
  if (created) await ensureToken(db, orgId, client.id, newShareToken());
  return { client, created, portal: await clientPortal(db, orgId, client.id, origin) };
}

/** Changes the portal's switches. `newLink: true` makes a new address (the old one stops working). Throws PortalInputError. */
export async function changePortal(db: D1, orgId: string, id: string, patch: Record<string, unknown>, origin: string): Promise<PortalView> {
  const { newLink, ...rest } = patch;
  if (Object.keys(rest).length) await updatePortal(db, orgId, id, rest, newShareToken);
  if (newLink === true) await rotateToken(db, orgId, id, newShareToken());
  return clientPortal(db, orgId, id, origin);
}

/** Every client's portal link and whether it is on, by client id, in two reads. */
export async function portalLinks(db: D1, orgId: string, origin: string): Promise<Map<string, { on: boolean; url: string | null }>> {
  const out = new Map<string, { on: boolean; url: string | null }>();
  const base = await linkBase(db, orgId, origin);
  try {
    const [shares, off] = await Promise.all([
      db.prepare("SELECT business_key, share_token FROM business_shares WHERE org_id = ?1").bind(orgId).all<{ business_key: string; share_token: string }>(),
      db.prepare("SELECT business_key FROM client_portals WHERE org_id = ?1 AND enabled = 0").bind(orgId).all<{ business_key: string }>(),
    ]);
    const disabled = new Set(off.results.map((r) => r.business_key));
    for (const r of shares.results) out.set(r.business_key, { on: !disabled.has(r.business_key), url: portalUrl(base, r.share_token) });
  } catch {
    // Portal tables missing (migrations not applied): no links.
  }
  return out;
}
