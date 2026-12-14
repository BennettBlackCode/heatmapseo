import { createRun, getAiDb, listRuns, NO_DB } from "@/lib/server/ai-visibility";
import { billingOn } from "@/lib/server/billing-env";
import { json, noStore } from "@/lib/server/db";
import { can, lockedMessage } from "@/lib/server/entitlements";
import { assertBudget } from "@/lib/server/spend";
import { estimateCost } from "@/tools/ai-visibility/engines";
import { getAiProvider } from "@/tools/ai-visibility/providers";
import { normalizeInput } from "@/tools/ai-visibility/run";
import type { AiVisibilityInput } from "@/tools/ai-visibility/types";
import { apiWorkspace, refusal } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

/** Every check, newest first, without its answers. Also says whether answers are real or demo. */
export async function GET() {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const provider = getAiProvider(ws.creds).id;
  const db = await getAiDb();
  if (!db) return json({ error: NO_DB, provider }, 501);
  return new Response(`{"provider":${JSON.stringify(provider)},"runs":${await listRuns(db, ws.id)}}`, { headers: { "Content-Type": "application/json", ...noStore } });
}

/**
 * Start a check. Nothing is asked (or billed) here: the run and its answer rows
 * are created, and POST …/advance does the work.
 *
 * `maxCostUsd` is an optional ceiling for callers that aren't a person looking
 * at the estimate (scripts, agents): the run is refused if it could cost more.
 */
export async function POST(request: Request) {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  if (!can(ws.plan, "ai-visibility")) return json({ error: lockedMessage("ai-visibility", billingOn()), upgrade: true }, 403);
  const db = await getAiDb();
  if (!db) return json({ error: NO_DB }, 501);
  let body: Partial<AiVisibilityInput> & { maxCostUsd?: number };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return json({ error: "Body must be JSON" }, 400);
  }
  let input: Required<AiVisibilityInput>;
  try {
    input = normalizeInput(body);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Invalid input" }, 400);
  }
  const provider = getAiProvider(ws.creds);
  const estimate = provider.id === "mock" ? 0 : estimateCost(input.prompts.length, input.engines, input.mode).usd;
  if (typeof body.maxCostUsd === "number" && estimate > body.maxCostUsd) return json({ error: `This check could cost up to $${estimate.toFixed(2)}, over the limit given`, estimate }, 402);
  try {
    if (estimate > 0) await assertBudget(db, ws, estimate);
  } catch (e) {
    const refused = refusal(e);
    if (refused) return refused;
    throw e;
  }
  return json({ run: await createRun(db, ws.id, input, provider) }, 201);
}
