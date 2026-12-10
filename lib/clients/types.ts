/**
 * A client: a business the agency works for. Keyed by the same `business.id`
 * that scans, audits and AI checks store, so everything run for that business
 * belongs to the client without any linking.
 *
 * No Next.js or browser imports: shared by the API routes, the MCP tools, the
 * browser store and the tests.
 */
import type { Business } from "@/tools/geogrid/types";

export interface Client {
  /** The business id. */
  id: string;
  /** The business as it was when added (or last refreshed). */
  business: Business;
  label: string | null;
  note: string | null;
  createdAt: string;
  updatedAt: string;
}

export const MAX_LABEL = 40;
export const MAX_NOTE = 2000;
/** Business ids are Google Place ids, "cid:…", "mock:…" or "manual:lat,lng". */
export const CLIENT_ID = /^[^\s/?#]{1,300}$/;

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : undefined);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

/** A Business from untrusted JSON, keeping only the fields the Business type has. Null when it isn't one. */
export function cleanBusiness(v: unknown): Business | null {
  if (!v || typeof v !== "object") return null;
  const b = v as Record<string, unknown>;
  const id = str(b.id, 300);
  const name = str(b.name, 300);
  const lat = num(b.lat);
  const lng = num(b.lng);
  if (!id || !CLIENT_ID.test(id) || !name || lat === undefined || lng === undefined || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  const out: Business = { id, name, address: str(b.address, 300) ?? "", lat, lng };
  const rating = num(b.rating);
  const reviews = num(b.reviews);
  const category = str(b.category, 120);
  const placeId = str(b.placeId, 200);
  const cid = str(b.cid, 40);
  if (rating !== undefined) out.rating = rating;
  if (reviews !== undefined) out.reviews = reviews;
  if (category) out.category = category;
  if (placeId) out.placeId = placeId;
  if (cid) out.cid = cid;
  // openNow is left out on purpose: it is true only at the moment it was looked up.
  return out;
}

/** "" and whitespace clear a field (null); a missing field is left alone (undefined). */
export function cleanText(v: unknown, max: number): string | null | undefined {
  if (v === null) return null;
  if (typeof v !== "string") return undefined;
  const t = v.trim().slice(0, max);
  return t || null;
}

/** Does this client match what was typed in a picker? Name first, then address. */
export function clientMatches(c: Pick<Client, "business" | "label">, q: string) {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  return [c.business.name, c.business.address, c.label ?? ""].some((s) => s.toLowerCase().includes(needle));
}

export const byName = (a: Client, b: Client) => a.business.name.localeCompare(b.business.name, "en", { sensitivity: "base" });
