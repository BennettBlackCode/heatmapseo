import { getSettingsDb } from "@/lib/server/app-settings";
import { billingOn } from "@/lib/server/billing-env";
import { json } from "@/lib/server/db";
import { can, lockedMessage } from "@/lib/server/entitlements";
import { assertBudget, charge, monthKey } from "@/lib/server/spend";
import { getAuditProvider } from "@/tools/gbp-audit/providers";
import { refOf, sameListing, type Profile } from "@/tools/gbp-audit/types";
import type { Business } from "@/tools/geogrid/types";
import { NEARBY_ROWS, nearbyUsd } from "@/tools/reviews/cost";
import { apiWorkspace, refusal } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);
const finite = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

/**
 * Competitor suggestions when the business has no geo-grid scan: the
 * most-reviewed listings in its category nearby, through the GBP audit's
 * listing search. Paid (about $0.016, plus a profile lookup when the category
 * isn't known), so the page only calls it when asked.
 */
export async function POST(request: Request) {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  if (!can(ws.plan, "reviews")) return json({ error: lockedMessage("reviews", billingOn()), upgrade: true }, 403);
  let b: Partial<Business>;
  try {
    b = ((await request.json()) as { business?: Partial<Business> }).business ?? {};
  } catch {
    return json({ error: "Body must be JSON" }, 400);
  }
  const name = text(b.name, 300);
  const lat = finite(b.lat);
  const lng = finite(b.lng);
  if (!name || lat === undefined || lng === undefined) return json({ error: "business needs a name, lat and lng" }, 400);
  const business: Business = { id: text(b.id, 300) ?? name, name, address: text(b.address, 300) ?? "", lat, lng, category: text(b.category, 120), placeId: text(b.placeId, 200), cid: text(b.cid, 40) };

  const provider = getAuditProvider(ws.creds, business);
  const ledger = provider.id === "mock" ? null : await getSettingsDb();
  try {
    await assertBudget(ledger, ws, nearbyUsd(!business.category));
    const at = new Date().toISOString();
    const self = refOf(business);
    const subject: Profile = business.category
      ? { key: business.id, name, address: business.address, lat, lng, category: business.category, categories: [], rating: null, reviews: null, photos: null, description: null, hours: null, website: null, phone: null, booking: false, claimed: null, attributes: null, services: null }
      : await provider.profile(self, at);
    const found = (await provider.nearby(subject, NEARBY_ROWS)).filter((c) => !sameListing(c, self) && !sameListing(c, refOf(subject)));
    const billed = provider.costLines().reduce((s, l) => s + l.usd, 0);
    await charge(ledger, ws.id, "reviews", `nearby-${monthKey()}`, billed);
    return json({ competitors: found, category: subject.category, cost: billed });
  } catch (e) {
    return refusal(e) ?? json({ error: e instanceof Error ? e.message : "The search failed" }, 502);
  }
}
