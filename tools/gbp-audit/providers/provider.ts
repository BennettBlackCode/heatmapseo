import type { ProviderId } from "@/tools/geogrid/types";
import type { BusinessRef, CostLine, Profile } from "../types";

/**
 * Where profile data comes from. One provider instance serves one audit, so it
 * can keep a ledger of what that audit was billed.
 *
 * The add-on lookups take a batch and return one entry per listing, in order;
 * `undefined` means that listing's answer didn't come back. They never throw
 * for one bad listing.
 */
export interface AuditProvider {
  id: ProviderId;
  /** The full profile. Throws when the listing can't be found. */
  profile(ref: BusinessRef, at: string): Promise<Profile>;
  /** Top listings near the profile in its category, biggest first. May include the profile itself. */
  nearby(subject: Profile, limit: number): Promise<BusinessRef[]>;
  recent(refs: BusinessRef[], at: string): Promise<Profile["recent"][]>;
  posts(refs: BusinessRef[], at: string): Promise<Profile["posts"][]>;
  qa(refs: BusinessRef[], at: string): Promise<Profile["qa"][]>;
  /** What the provider has billed so far, by kind of call. */
  costLines(): CostLine[];
}
