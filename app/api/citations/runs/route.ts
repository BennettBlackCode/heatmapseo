import { billingOn } from "@/lib/server/billing-env";
import { createRun, getCitationDb, listSummaries, NO_DB } from "@/lib/server/citations";
import { getSettingsDb } from "@/lib/server/app-settings";
import { json, noStore } from "@/lib/server/db";
import { can, lockedMessage } from "@/lib/server/entitlements";
import { assertBudget, charge } from "@/lib/server/spend";
import { estimateUsd, USD } from "@/tools/citations/cost";
import { domainOf, fmtPhone, phoneDigits } from "@/tools/citations/match";
import { getCitationProvider } from "@/tools/citations/providers";
import { normalizeInput } from "@/tools/citations/run";
import type { CitationInput } from "@/tools/citations/types";
import { apiWorkspace, refusal } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

/** Every check, newest first, as summaries. Also says whether results are real or demo. */
export async function GET() {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const provider = getCitationProvider(ws.creds).id;
  const db = await getCitationDb();
  if (!db) return json({ error: NO_DB, provider }, 501);
  return new Response(`{"provider":${JSON.stringify(provider)},"runs":${await listSummaries(db, ws.id)}}`, { headers: { "Content-Type": "application/json", ...noStore } });
}

/**
 * Start a check. Only the Google profile lookup can happen here (when neither a
 * phone nor a website was given); the searches are posted by the first
 * POST …/advance.
 *
 * `maxCostUsd` is an optional ceiling for callers that aren't a person looking
 * at the estimate (scripts, agents): the check is refused if it could cost more.
 */
export async function POST(request: Request) {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  if (!can(ws.plan, "citations")) return json({ error: lockedMessage("citations", billingOn()), upgrade: true }, 403);
  const db = await getCitationDb();
  if (!db) return json({ error: NO_DB }, 501);
  let body: Partial<CitationInput> & { maxCostUsd?: number };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return json({ error: "Body must be JSON" }, 400);
  }
  let input: Required<CitationInput>;
  try {
    input = normalizeInput(body);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Invalid input" }, 400);
  }
  const provider = getCitationProvider(ws.creds);
  const lookup = !input.nap.phone && !input.nap.website;
  const estimate = provider.id === "mock" ? 0 : estimateUsd({ category: input.business.category, tier: input.tier, lookup });
  if (typeof body.maxCostUsd === "number" && estimate > body.maxCostUsd) return json({ error: `This check could cost up to $${estimate.toFixed(2)}, over the limit given`, estimate }, 402);
  const ledger = provider.id === "mock" ? null : ((await getSettingsDb()) ?? db);
  try {
    if (estimate > 0) await assertBudget(ledger, ws, estimate);
  } catch (e) {
    const refused = refusal(e);
    if (refused) return refused;
    throw e;
  }
  let extra: { label: string; usd: number } | undefined;
  if (lookup) {
    try {
      const p = await provider.profile(input.business);
      input = { ...input, nap: { ...input.nap, phone: phoneDigits(p.phone) ? fmtPhone(phoneDigits(p.phone)) : "", website: domainOf(p.website), address: input.nap.address || p.address } };
      extra = { label: "Google profile", usd: p.cost || (provider.id === "mock" ? 0 : USD.profile) };
    } catch {
      // Not fatal: the check runs on the name and address alone.
    }
  }
  const run = await createRun(db, ws.id, input, provider, extra);
  if (extra) await charge(ledger, ws.id, "citations", run.id, extra.usd);
  return json({ run }, 201);
}
