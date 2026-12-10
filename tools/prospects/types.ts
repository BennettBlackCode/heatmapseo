import type { Audit } from "@/tools/gbp-audit/types";
import type { Business, ProviderId, Scan } from "@/tools/geogrid/types";

/**
 * A prospect report: a one-off sales report for a business that isn't a client
 * yet. It owns nothing itself: it points at the scans (one per keyword) and the
 * optional GBP audit that were run for it through the ordinary routes, so spend,
 * the cap and the ledger all apply as usual.
 */
export interface Prospect {
  id: string;
  createdAt: string;
  business: Business;
  keywords: string[];
  /** One per keyword, same order. */
  scanIds: string[];
  auditId: string | null;
  provider: ProviderId;
  /** Set while a public share link is on. Kept beside the record, never inside its JSON. */
  shareToken?: string | null;
}

/** A prospect with everything it points at, as the report page and the share link receive it. */
export interface ProspectBundle {
  prospect: Prospect;
  /** Full scans, in keyword order. A scan that was deleted is simply missing. */
  scans: Scan[];
  audit: Audit | null;
}

export const MAX_KEYWORDS = 3;

export function isProspectLike(v: unknown): v is Prospect {
  const p = v as Partial<Prospect> | null;
  return !!p && typeof p.id === "string" && typeof p.createdAt === "string" && !!p.business && typeof p.business.id === "string" && Array.isArray(p.keywords) && Array.isArray(p.scanIds);
}
