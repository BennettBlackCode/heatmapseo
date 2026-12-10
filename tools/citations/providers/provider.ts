import type { Business, ProviderId } from "@/tools/geogrid/types";
import type { PageCapture, ResultItem } from "../match";
import type { Nap } from "../types";

export interface SearchRequest {
  tag: string;
  keyword: string;
  depth: number;
}

export interface Posted {
  tag: string;
  /** Missing when the task wasn't accepted. */
  taskId?: string;
  error?: string;
  /** USD billed for it. */
  cost: number;
}

/** One organic result. `host` is the result's site even when `url` is a Google redirect link. */
export interface SearchItem extends ResultItem {
  host: string;
}

export type Collected = { pending: true } | { items: SearchItem[] } | { error: string };

export interface PageRead {
  url: string;
  /** What the page showed, when it could be loaded. */
  capture?: PageCapture;
  /** HTTP status the page answered with. */
  status?: number;
  cost: number;
}

/**
 * Where citation data comes from. Every call that costs money reports what it
 * was billed; the run adds it up and the server records it in the ledger.
 */
export interface CitationProvider {
  id: ProviderId;
  /** Queue searches, many in one call. One entry per request, in order. Billed here. */
  post(requests: SearchRequest[], nap: Nap): Promise<Posted[]>;
  /** A queued search: still waiting, or its organic results. Free. */
  collect(taskId: string): Promise<Collected>;
  /** Read listing pages, up to PAGES_PER_CALL in one call. One entry per URL, in order. */
  pages(urls: string[], nap: Nap): Promise<PageRead[]>;
  /** The real address behind a Google redirect link, or null. Free. */
  resolve(url: string): Promise<string | null>;
  /** The page loaded straight from the server, for sites the page reader couldn't get into. Free; often blocked. */
  fetchDirect(url: string): Promise<PageCapture | null>;
  /** Phone and website from the Google profile. */
  profile(business: Business): Promise<{ phone: string; website: string; address: string; cost: number }>;
}

export const PAGES_PER_CALL = 20;
