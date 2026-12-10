import { advanceRun, getAiDb, NO_DB } from "@/lib/server/ai-visibility";
import { json, SCAN_ID } from "@/lib/server/db";
import { getAiProvider } from "@/tools/ai-visibility/providers";
import { apiWorkspace } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

/**
 * Do the next slice of a run and return where it stands.
 *
 * Why slices: a live answer can take two minutes and a Worker holds six
 * outgoing connections, so each call asks at most five answers (or posts the
 * queue, or collects from it) and returns. The page calls this in a loop,
 * waiting `waitMs` between calls. It is safe to call from several places at
 * once: answers are claimed in the database before they are paid for.
 */
export async function POST(_req: Request, ctx: RouteContext<"/api/ai-visibility/runs/[id]/advance">) {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const { id } = await ctx.params;
  const db = await getAiDb();
  if (!db) return json({ error: NO_DB }, 501);
  if (!SCAN_ID.test(id)) return json({ error: "Not found" }, 404);
  try {
    const step = await advanceRun(db, ws.id, getAiProvider(ws.creds), id);
    return step ? json(step) : json({ error: "Not found" }, 404);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "The check couldn't continue" }, 502);
  }
}
