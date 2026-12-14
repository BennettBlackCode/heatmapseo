import { billingOn } from "@/lib/server/billing-env";
import { json, noStore } from "@/lib/server/db";
import { createRun, listRuns, NO_REVIEWS_DB } from "@/lib/server/reviews";
import { getReviewsDb } from "@/lib/server/reviews-db";
import { can, lockedMessage } from "@/lib/server/entitlements";
import { assertBudget } from "@/lib/server/spend";
import { getReviewsProvider } from "@/tools/reviews/providers";
import { estimateRun, normalizeInput } from "@/tools/reviews/run";
import { apiWorkspace, refusal } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

/** Every run, newest first, as summaries. Also says whether reviews are real or demo. */
export async function GET() {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const provider = getReviewsProvider(ws.creds).id;
  const db = await getReviewsDb();
  if (!db) return json({ error: NO_REVIEWS_DB, provider }, 501);
  return new Response(`{"provider":${JSON.stringify(provider)},"runs":${await listRuns(db, ws.id)}}`, { headers: { "Content-Type": "application/json", ...noStore } });
}

/**
 * Start a run. Nothing is billed here: the row is created and POST …/advance
 * sends the tasks and collects them. `maxCostUsd` is an optional ceiling for
 * callers that aren't a person looking at the estimate.
 */
export async function POST(request: Request) {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  if (!can(ws.plan, "reviews")) return json({ error: lockedMessage("reviews", billingOn()), upgrade: true }, 403);
  const db = await getReviewsDb();
  if (!db) return json({ error: NO_REVIEWS_DB }, 501);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Body must be JSON" }, 400);
  }
  let input: ReturnType<typeof normalizeInput>;
  try {
    input = normalizeInput(body);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Invalid input" }, 400);
  }
  const provider = getReviewsProvider(ws.creds);
  const estimate = provider.id === "mock" ? 0 : estimateRun(input);
  const ceiling = (body as { maxCostUsd?: unknown }).maxCostUsd;
  if (typeof ceiling === "number" && estimate > ceiling) return json({ error: `This run could cost up to $${estimate.toFixed(3)}, over the limit given`, estimate }, 402);
  try {
    if (estimate > 0) await assertBudget(db, ws, estimate);
  } catch (e) {
    const refused = refusal(e);
    if (refused) return refused;
    throw e;
  }
  return json({ run: await createRun(db, ws.id, input, provider) }, 201);
}
