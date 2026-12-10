import { getAiDb, NO_DB, retryFailed } from "@/lib/server/ai-visibility";
import { json, SCAN_ID } from "@/lib/server/db";
import { apiWorkspace } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

/** Put a run's failed answers back in line. They are asked (and billed) again on the next …/advance. */
export async function POST(_req: Request, ctx: RouteContext<"/api/ai-visibility/runs/[id]/retry">) {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const { id } = await ctx.params;
  const db = await getAiDb();
  if (!db) return json({ error: NO_DB }, 501);
  if (!SCAN_ID.test(id) || !(await retryFailed(db, ws.id, id))) return json({ error: "Not found" }, 404);
  return json({ ok: true });
}
