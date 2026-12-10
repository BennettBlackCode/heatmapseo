/**
 * Clients in D1 (migrations 0006, 0011), one list per workspace. Plain functions over a D1 handle, with no
 * Next.js imports, so the routes, the MCP tools and the tests share them.
 * getClientDb (./clients-db.ts) finds the handle.
 */
import { byName, cleanBusiness, cleanText, MAX_LABEL, MAX_NOTE, type Client } from "../clients/types";
import type { Business } from "../../tools/geogrid/types";
import type { D1 } from "./d1";
import { removePortal } from "./portal";

interface Row {
  id: string;
  business: string;
  label: string | null;
  note: string | null;
  created_at: string;
  updated_at: string;
}

const COLUMNS = "id, business, label, note, created_at, updated_at";

const toClient = (r: Row): Client => ({ id: r.id, business: JSON.parse(r.business) as Business, label: r.label, note: r.note, createdAt: r.created_at, updatedAt: r.updated_at });

export async function listClients(db: D1, orgId: string): Promise<Client[]> {
  const { results } = await db.prepare(`SELECT ${COLUMNS} FROM clients WHERE org_id = ?1 ORDER BY name COLLATE NOCASE LIMIT 2000`).bind(orgId).all<Row>();
  return results.map(toClient).sort(byName);
}

export async function getClient(db: D1, orgId: string, id: string): Promise<Client | null> {
  const row = await db.prepare(`SELECT ${COLUMNS} FROM clients WHERE org_id = ?1 AND id = ?2`).bind(orgId, id).first<Row>();
  return row ? toClient(row) : null;
}

export class ClientInputError extends Error {}

/**
 * Add a business as a client. Adding one that is already a client refreshes its
 * snapshot (rating, reviews) and keeps its label and note unless new ones are given.
 */
export async function addClient(db: D1, orgId: string, body: { business?: unknown; label?: unknown; note?: unknown }, now = new Date().toISOString()): Promise<{ client: Client; created: boolean }> {
  const business = cleanBusiness(body.business);
  if (!business) throw new ClientInputError("`business` must be a business with an id, a name, lat and lng.");
  const label = cleanText(body.label, MAX_LABEL);
  const note = cleanText(body.note, MAX_NOTE);
  const before = await getClient(db, orgId, business.id);
  await db
    .prepare(
      `INSERT INTO clients (org_id, id, business, name, label, note, created_at, updated_at)
       VALUES (?7, ?1, ?2, ?3, ?4, ?5, ?6, ?6)
       ON CONFLICT(org_id, id) DO UPDATE SET business = ?2, name = ?3, label = COALESCE(?4, label), note = COALESCE(?5, note), updated_at = ?6`,
    )
    .bind(business.id, JSON.stringify(business), business.name, label ?? null, note ?? null, now, orgId)
    .run();
  return { client: (await getClient(db, orgId, business.id))!, created: !before };
}

/** Change a client's label, note or business snapshot. Fields left out stay as they are; null or "" clears label and note. */
export async function updateClient(db: D1, orgId: string, id: string, body: { business?: unknown; label?: unknown; note?: unknown }, now = new Date().toISOString()): Promise<Client | null> {
  const current = await getClient(db, orgId, id);
  if (!current) return null;
  let business = current.business;
  if (body.business !== undefined) {
    const next = cleanBusiness(body.business);
    if (!next || next.id !== id) throw new ClientInputError("`business` must be the same business (matching id).");
    business = next;
  }
  const label = cleanText(body.label, MAX_LABEL);
  const note = cleanText(body.note, MAX_NOTE);
  const next: Client = { ...current, business, label: label === undefined ? current.label : label, note: note === undefined ? current.note : note, updatedAt: now };
  await db.prepare("UPDATE clients SET business = ?2, name = ?3, label = ?4, note = ?5, updated_at = ?6 WHERE id = ?1 AND org_id = ?7").bind(id, JSON.stringify(business), business.name, next.label, next.note, now, orgId).run();
  return next;
}

/** Removes the client and turns its portal link off. Its scans, audits and checks stay where they are. */
export async function deleteClient(db: D1, orgId: string, id: string) {
  await db.prepare("DELETE FROM clients WHERE org_id = ?1 AND id = ?2").bind(orgId, id).run();
  try {
    await removePortal(db, orgId, id);
  } catch {
    // Portal tables missing (migrations not applied): there is no link to turn off.
  }
}
