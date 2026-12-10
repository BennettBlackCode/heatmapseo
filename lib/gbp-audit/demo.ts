import { SAMPLE_BUSINESSES } from "@/tools/geogrid/providers/mock";
import { mockNearby, mockProfile } from "@/tools/gbp-audit/providers/mock";
import { buildReport } from "@/tools/gbp-audit/report";
import { ADDONS, refOf, type Audit } from "@/tools/gbp-audit/types";

/** Build one finished demo audit, in memory, with no network. */
export function demoAudit(args: { id: string; businessId: string; at: string; competitors?: number }): Audit {
  const business = SAMPLE_BUSINESSES.find((b) => b.id === args.businessId) ?? SAMPLE_BUSINESSES[0];
  const opts = { at: args.at, category: business.category };
  const audit: Audit = {
    id: args.id,
    createdAt: args.at,
    provider: "mock",
    business,
    subject: mockProfile({ ...refOf(business), rating: business.rating, reviews: business.reviews }, { ...opts, subject: true }),
    competitors: mockNearby(business, args.competitors ?? 3).map((ref) => mockProfile(ref, opts)),
    competitorSource: "nearby",
    addons: ADDONS,
    cost: 0,
    costLines: [],
    notes: [],
    score: 0,
  };
  return { ...audit, score: buildReport(audit).score };
}

/**
 * Sample audits shown in demo mode so every screen has something in it.
 * Fixed dates and ids: the demo looks the same for everyone, every time.
 */
export function demoAudits(): Audit[] {
  return [
    demoAudit({ id: "demo-audit-plumber-1", businessId: "mock:austin-plumbing", at: "2026-11-02T16:00:00Z" }),
    demoAudit({ id: "demo-audit-plumber-2", businessId: "mock:austin-plumbing", at: "2026-11-30T16:05:00Z" }),
    demoAudit({ id: "demo-audit-hvac-1", businessId: "mock:hill-country-hvac", at: "2026-11-29T19:10:00Z" }),
    demoAudit({ id: "demo-audit-dental-1", businessId: "mock:mile-high-dental", at: "2026-11-28T18:30:00Z", competitors: 4 }),
  ];
}
