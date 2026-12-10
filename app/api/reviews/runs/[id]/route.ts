import { json, SCAN_ID } from "@/lib/server/db";
import { deleteRun, loadRun, NO_REVIEWS_DB } from "@/lib/server/reviews";
import { getReviewsDb } from "@/lib/server/reviews-db";
import { apiWorkspace } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

type Ctx = RouteContext<"/api/reviews/runs/[id]">;

export async function GET(_req: Request, ctx: Ctx) {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const { id } = await ctx.params;
  const db = await getReviewsDb();
  if (!db) return json({ error: NO_REVIEWS_DB }, 501);
  if (!SCAN_ID.test(id)) return json({ error: "Not found" }, 404);
  const run = await loadRun(db, ws.id, id);
  return run ? json({ run }) : json({ error: "Not found" }, 404);
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const { id } = await ctx.params;
  const db = await getReviewsDb();
  if (!db) return json({ error: NO_REVIEWS_DB }, 501);
  if (!SCAN_ID.test(id)) return json({ error: "Not found" }, 404);
  await deleteRun(db, ws.id, id);
  return json({ ok: true });
}
