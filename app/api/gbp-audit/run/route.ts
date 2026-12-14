import { getSettingsDb } from "@/lib/server/app-settings";
import { billingOn } from "@/lib/server/billing-env";
import { json } from "@/lib/server/db";
import { can, lockedMessage } from "@/lib/server/entitlements";
import { assertBudget, charge } from "@/lib/server/spend";
import { estimateUsd } from "@/tools/gbp-audit/cost";
import { getAuditDb, saveAudit } from "@/lib/server/gbp-db";
import { runAudit } from "@/tools/gbp-audit";
import { getAuditProvider } from "@/tools/gbp-audit/providers";
import { ADDONS, clampCount, MAX_COMPETITORS, type AddonId, type BusinessRef, type GbpAuditInput } from "@/tools/gbp-audit/types";
import type { Business } from "@/tools/geogrid/types";
import { apiWorkspace, refusal } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);
const finite = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

function refFrom(v: unknown): BusinessRef | null {
  const r = v as Partial<BusinessRef> | null;
  const name = text(r?.name, 300);
  if (!name) return null;
  return { name, placeId: text(r?.placeId, 200), cid: text(r?.cid, 40), lat: finite(r?.lat), lng: finite(r?.lng), address: text(r?.address, 300), rating: finite(r?.rating), reviews: finite(r?.reviews) };
}

/**
 * Runs one audit and stores it.
 *
 * The whole audit happens inside this request (about 20–60 s): at most 15 paid
 * DataForSEO calls plus up to 30 free polls, under a Worker's 50-subrequest
 * floor. It is saved here rather than by the browser, so a result that was paid
 * for is kept even if the tab closes while it runs.
 */
export async function POST(request: Request) {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  if (!can(ws.plan, "gbp-audit")) return json({ error: lockedMessage("gbp-audit", billingOn()), upgrade: true }, 403);
  let body: Partial<GbpAuditInput>;
  try {
    body = (await request.json()) as Partial<GbpAuditInput>;
  } catch {
    return json({ error: "Body must be JSON" }, 400);
  }
  const b = body.business as Partial<Business> | undefined;
  const name = text(b?.name, 300);
  const id = text(b?.id, 300);
  if (!b || !name || !id) return json({ error: "business is required" }, 400);
  const lat = finite(b.lat);
  const lng = finite(b.lng);
  if (lat === undefined || lng === undefined || Math.abs(lat) > 90 || Math.abs(lng) > 180) return json({ error: "business needs a valid lat and lng" }, 400);
  const business: Business = { id, name, address: text(b.address, 300) ?? "", lat, lng, rating: finite(b.rating), reviews: finite(b.reviews), category: text(b.category, 120), placeId: text(b.placeId, 200), cid: text(b.cid, 40) };

  const competitors = Array.isArray(body.competitors) ? body.competitors.map(refFrom).filter((r): r is BusinessRef => r !== null).slice(0, MAX_COMPETITORS) : undefined;
  const addons = Array.isArray(body.addons) ? ADDONS.filter((a) => (body.addons as AddonId[]).includes(a)) : ADDONS;
  const input: GbpAuditInput = {
    business,
    competitors: competitors?.length ? competitors : undefined,
    // A re-run sends the first audit's competitors back, with where they came from.
    competitorSource: body.competitorSource === "scan" || body.competitorSource === "nearby" ? body.competitorSource : "given",
    sourceKeyword: text(body.sourceKeyword, 200),
    competitorCount: clampCount(body.competitorCount),
    addons,
  };

  try {
    const provider = getAuditProvider(ws.creds, business);
    // Real money: refuse a run that would pass the monthly cap, and record what this one is billed.
    const ledger = provider.id === "mock" ? null : await getSettingsDb();
    await assertBudget(ledger, ws, estimateUsd(input));
    const audit = await runAudit(input, provider);
    await charge(ledger, ws.id, "gbp-audit", audit.id, audit.cost);
    const db = await getAuditDb();
    let stored = false;
    if (db) {
      try {
        await saveAudit(db, ws.id, audit);
        stored = true;
      } catch (e) {
        console.error("[gbp-audit] save failed", e);
      }
    }
    return json({ audit, stored });
  } catch (e) {
    return refusal(e) ?? json({ error: e instanceof Error ? e.message : "Audit failed" }, 502);
  }
}
