import { billingOn } from "@/lib/server/billing-env";
import { getCitationDb } from "@/lib/server/citations";
import { getSettingsDb } from "@/lib/server/app-settings";
import { json } from "@/lib/server/db";
import { can, lockedMessage } from "@/lib/server/entitlements";
import { assertBudget, charge, LOOKUP_TOOL, monthKey } from "@/lib/server/spend";
import { USD } from "@/tools/citations/cost";
import { domainOf, fmtPhone, phoneDigits } from "@/tools/citations/match";
import { getCitationProvider } from "@/tools/citations/providers";
import type { Business } from "@/tools/geogrid/types";
import { apiWorkspace, refusal } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

/**
 * The phone, website and address on a business's Google profile, to fill the
 * details a check compares against. One Business Info call ($0.0054), recorded
 * with the month's business lookups.
 */
export async function POST(request: Request) {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  if (!can(ws.plan, "citations")) return json({ error: lockedMessage("citations", billingOn()), upgrade: true }, 403);
  let body: { business?: Partial<Business> };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return json({ error: "Body must be JSON" }, 400);
  }
  const b = body.business;
  if (!b || typeof b.name !== "string" || typeof b.lat !== "number" || typeof b.lng !== "number") return json({ error: "business is required" }, 400);
  const provider = getCitationProvider(ws.creds);
  const ledger = provider.id === "mock" ? null : ((await getSettingsDb()) ?? (await getCitationDb()));
  try {
    if (provider.id !== "mock") await assertBudget(ledger, ws, USD.profile);
    const p = await provider.profile({ id: String(b.id ?? ""), name: b.name, address: String(b.address ?? ""), lat: b.lat, lng: b.lng, placeId: b.placeId, cid: b.cid });
    if (provider.id !== "mock") await charge(ledger, ws.id, LOOKUP_TOOL, monthKey(), p.cost || USD.profile);
    const digits = phoneDigits(p.phone);
    return json({ phone: digits ? fmtPhone(digits) : "", website: domainOf(p.website), address: p.address });
  } catch (e) {
    return refusal(e) ?? json({ error: e instanceof Error ? e.message : "Lookup failed" }, 502);
  }
}
