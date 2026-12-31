import type { Business, ProviderId } from "@/tools/geogrid/types";

/** Enough to look a listing up again: ids when we have them, otherwise the name and where it is. */
export interface BusinessRef {
  name: string;
  placeId?: string;
  cid?: string;
  lat?: number;
  lng?: number;
  address?: string;
  /** What the list it came from showed. Only the demo provider reads these. */
  rating?: number;
  reviews?: number;
}

/**
 * Optional extra lookups, each billed per business:
 *   reviews  the 20 newest reviews (how fast they arrive, how many get a reply)
 *   posts    the 10 newest profile updates (when the last one went up)
 *   qa       the questions on the profile (how many have an answer)
 */
export type AddonId = "reviews" | "posts" | "qa";
export const ADDONS: AddonId[] = ["reviews", "posts", "qa"];

/**
 * One Business Profile as Google shows it.
 * `null` means Google has nothing there; `undefined` means we didn't look
 * (the add-on was off, or the lookup didn't come back).
 */
export interface Profile {
  key: string;
  name: string;
  placeId?: string;
  cid?: string;
  mapsUrl?: string;
  address: string | null;
  lat?: number;
  lng?: number;
  category: string | null;
  /** Secondary categories. */
  categories: string[];
  rating: number | null;
  reviews: number | null;
  photos: number | null;
  description: string | null;
  /** Days of the week with opening hours, or null when none are set. */
  hours: { days: number; allDay: boolean } | null;
  /** The linked site's domain. */
  website: string | null;
  phone: string | null;
  booking: boolean;
  claimed: boolean | null;
  /** Attribute names ("Online estimates", "Women-owned"). Null when the provider didn't capture them, which is not the same as none being set. */
  attributes: string[] | null;
  /** Services listed on the profile. Null when the provider didn't capture them. */
  services: number | null;
  recent?: { perMonth: number; replyRate: number; sample: number };
  posts?: { last: string | null; in30: number };
  qa?: { total: number; answered: number };
}

export interface CostLine {
  label: string;
  calls: number;
  usd: number;
}

export type CompetitorSource = "scan" | "nearby" | "given";

export interface GbpAuditInput {
  business: Business;
  /** Who to compare against. Leave out to find the top nearby listings in the same category. */
  competitors?: BusinessRef[];
  /** Where `competitors` came from, when given ("scan" = the business's latest geo-grid scan). */
  competitorSource?: CompetitorSource;
  /** The geo-grid keyword the competitors rank for, when they came from a scan. */
  sourceKeyword?: string;
  /** How many competitors to compare against (1–5). Default 3. */
  competitorCount?: number;
  /** Extra lookups to include. Default: all of them. */
  addons?: AddonId[];
  /** ISO time of the audit. Only the demo provider uses it (for repeatable history). */
  at?: string;
}

export interface Audit {
  id: string;
  createdAt: string;
  provider: ProviderId;
  business: Business;
  subject: Profile;
  competitors: Profile[];
  competitorSource: CompetitorSource;
  sourceKeyword?: string;
  addons: AddonId[];
  /** USD DataForSEO reported for every call this audit made. 0 on demo data. */
  cost: number;
  costLines: CostLine[];
  /** Things that didn't come back (a competitor that couldn't be loaded, a slow add-on). */
  notes: string[];
  /** 0–100, stored so lists and history don't have to rebuild the report. */
  score: number;
  /** Set while a public share link is on. Kept beside the audit on the server, never inside its JSON. */
  shareToken?: string | null;
}

/** What lists are served: enough for a card and the history strip. */
export interface AuditSummary {
  id: string;
  createdAt: string;
  provider: ProviderId;
  business: Business;
  score: number;
  /** Mean score of the competitors, when there are any. */
  rivalScore: number | null;
  fixes: number;
  competitors: number;
  cost: number;
}

export const DEFAULT_COMPETITORS = 3;
export const MAX_COMPETITORS = 5;

export const clampCount = (n: unknown) => Math.min(MAX_COMPETITORS, Math.max(1, Math.round(Number(n) || DEFAULT_COMPETITORS)));

export function refOf(p: { name: string; placeId?: string; cid?: string; lat?: number; lng?: number; address?: string | null }): BusinessRef {
  return { name: p.name, placeId: p.placeId, cid: p.cid, lat: p.lat, lng: p.lng, address: p.address ?? undefined };
}

const norm = (s: string) => s.toLowerCase().replace(/&/g, " and ").replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();

/** The same listing? Ids first, then the name. */
export function sameListing(a: BusinessRef, b: BusinessRef) {
  if (a.placeId && b.placeId) return a.placeId === b.placeId;
  if (a.cid && b.cid) return a.cid === b.cid;
  return !!norm(a.name) && norm(a.name) === norm(b.name);
}

export function isAuditLike(v: unknown): v is Audit {
  const a = v as Partial<Audit> | null;
  return !!a && typeof a.id === "string" && typeof a.createdAt === "string" && !!a.business && typeof a.business.id === "string" && !!a.subject && typeof a.subject.name === "string" && Array.isArray(a.competitors) && Array.isArray(a.addons);
}
