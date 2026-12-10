import { json, SCAN_ID } from "@/lib/server/db";
import { advanceRun, NO_REVIEWS_DB } from "@/lib/server/reviews";
import { getReviewsDb } from "@/lib/server/reviews-db";
import { getReviewsProvider } from "@/tools/reviews/providers";
import { apiWorkspace } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

/**
 * Do the next slice of a run (send its tasks, or collect the ones that are
 * ready) and return where it stands. The page calls this in a loop, waiting
 * `waitMs` between calls. Safe from several tabs at once: sending is claimed in
 * the database before it is paid for, and collecting is free.
 */
export async function POST(_req: Request, ctx: RouteContext<"/api/reviews/runs/[id]/advance">) {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const { id } = await ctx.params;
  const db = await getReviewsDb();
  if (!db) return json({ error: NO_REVIEWS_DB }, 501);
  if (!SCAN_ID.test(id)) return json({ error: "Not found" }, 404);
  try {
    const step = await advanceRun(db, ws.id, getReviewsProvider(ws.creds), id);
    return step ? json(step) : json({ error: "Not found" }, 404);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "The run couldn't continue" }, 502);
  }
}
