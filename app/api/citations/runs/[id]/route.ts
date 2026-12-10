import { deleteRun, getCitationDb, loadRun, NO_DB } from "@/lib/server/citations";
import { json, SCAN_ID } from "@/lib/server/db";
import { apiWorkspace } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

type Ctx = RouteContext<"/api/citations/runs/[id]">;

/** One check, with its share token beside it. */
export async function GET(_req: Request, ctx: Ctx) {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const { id } = await ctx.params;
  const db = await getCitationDb();
  if (!db) return json({ error: NO_DB }, 501);
  const run = SCAN_ID.test(id) ? await loadRun(db, ws.id, id) : null;
  return run ? json({ run }) : json({ error: "Not found" }, 404);
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const { id } = await ctx.params;
  const db = await getCitationDb();
  if (!db) return json({ error: NO_DB }, 501);
  if (!SCAN_ID.test(id)) return json({ error: "Not found" }, 404);
  await deleteRun(db, ws.id, id);
  return json({ ok: true });
}
