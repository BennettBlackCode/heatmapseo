import type { Business, ProviderId } from "@/tools/geogrid/types";
import type { Tier } from "./directories";

/**
 * The business's own details, the ones every listing is checked against. They
 * start from the Google profile and can be edited before a run (an old phone
 * number or a moved address is exactly what this tool hunts for).
 */
export interface Nap {
  name: string;
  address: string;
  phone: string;
  /** A domain or URL; compared by domain. Empty when the business has no site. */
  website: string;
}

export type Field = "name" | "address" | "phone" | "website";
export const FIELDS: Field[] = ["name", "address", "phone", "website"];

/**
 *   ok       matches the business
 *   wrong    something else is shown (the value seen is kept)
 *   missing  the listing shows nothing for it
 *   unknown  we couldn't tell (page unreadable, the snippet doesn't include it)
 */
export type FieldState = "ok" | "wrong" | "missing" | "unknown";

export interface FieldCheck {
  state: FieldState;
  /** What the listing shows, when it shows something. */
  seen?: string;
  /** Where `seen` came from: the listing page itself, or Google's search snippet. */
  from?: "page" | "snippet";
}

/**
 *   pending     not searched yet
 *   found       a listing for this business is on the directory
 *   missing     no listing turned up
 *   unchecked   can't check: the directory has no page Google can see, or
 *               Google's coverage of it is too thin for a miss to mean anything
 *   failed      the search itself failed (not billed twice: never retried)
 */
export type ListingStatus = "pending" | "found" | "missing" | "unchecked" | "failed";

export interface Listing {
  /** Directory id (tools/citations/directories.ts). */
  dir: string;
  status: ListingStatus;
  url?: string;
  title?: string;
  snippet?: string;
  /** How sure the match is, 0–1 (name similarity plus city / phone in the result). */
  match?: number;
  /** The listing page: "read" when its details came from the page, "blocked" when it couldn't be read. */
  page?: "pending" | "read" | "blocked";
  fields?: Record<Field, FieldCheck>;
}

/** A page outside the directory list that mentions the business (found by the name search). */
export interface OtherListing {
  url: string;
  domain: string;
  title: string;
  snippet: string;
  /** The phone in the snippet is the business's, or another number. Null when there is none. */
  phone: "ok" | "wrong" | null;
  phoneSeen?: string;
}

export interface CostLine {
  label: string;
  calls: number;
  usd: number;
}

/** One search sent to the provider's queue. */
export interface SearchTask {
  /** "dir:yelp", "name", "phone". */
  tag: string;
  keyword: string;
  taskId?: string;
  state: "todo" | "queued" | "done" | "failed";
  postedAt?: string;
}

export interface CitationInput {
  business: Business;
  nap: Nap;
  /** Core directories only, or every one that fits the business. Default all. */
  tier?: Tier;
}

export type RunStatus = "running" | "done" | "failed";

export interface CitationRun {
  id: string;
  createdAt: string;
  updatedAt?: string;
  provider: ProviderId;
  business: Business;
  nap: Nap;
  tier: Tier;
  status: RunStatus;
  /** Where a running check is: searching, reading listing pages, done. */
  phase: "search" | "verify" | "done";
  listings: Listing[];
  others: OtherListing[];
  searches: SearchTask[];
  /** The most it could cost, shown before it ran. */
  estimate: number;
  /** USD DataForSEO reported. 0 on demo data. */
  cost: number;
  costLines: CostLine[];
  notes: string[];
  /** 0–100. Kept so lists don't have to rebuild the report. */
  score: number;
  /** Set while a public share link is on. Kept beside the run on the server, never inside its JSON. */
  shareToken?: string | null;
}

/** What lists are served: enough for a card, a client tab and the history picker. */
export interface CitationSummary {
  id: string;
  createdAt: string;
  provider: ProviderId;
  business: Business;
  status: RunStatus;
  score: number;
  /** Listings found / directories that could be checked. */
  live: number;
  checked: number;
  /** Found listings with a wrong or missing detail. */
  toFix: number;
  missing: number;
  cost: number;
}

export function isRunLike(v: unknown): v is CitationRun {
  const r = v as Partial<CitationRun> | null;
  return !!r && typeof r.id === "string" && typeof r.createdAt === "string" && !!r.business && typeof r.business.name === "string" && !!r.nap && Array.isArray(r.listings) && Array.isArray(r.others);
}
