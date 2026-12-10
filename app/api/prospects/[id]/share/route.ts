import { json, newShareToken } from "@/lib/server/db";
import { getProspect, shareProspect, unshareProspect } from "@/lib/server/prospects";
import { getProspectDb, NO_PROSPECTS_DB } from "@/lib/server/prospects-db";
import { apiWorkspace } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

type Ctx = RouteContext<"/api/prospects/[id]/share">;

/** Turn the public link on. Returns the existing token if there is one, so the URL stays stable. */
export async function POST(_req: Request, ctx: Ctx) {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const { id } = await ctx.params;
  const db = await getProspectDb();
  if (!db) return json({ error: NO_PROSPECTS_DB }, 501);
  if (!(await getProspect(db, ws.id, id))) return json({ error: "Not found" }, 404);
  const token = await shareProspect(db, ws.id, id, newShareToken());
  return token ? json({ token }) : json({ error: "Not found" }, 404);
}

/** Turn the link off. The old URL stops working at once. */
export async function DELETE(_req: Request, ctx: Ctx) {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const { id } = await ctx.params;
  const db = await getProspectDb();
  if (!db) return json({ error: NO_PROSPECTS_DB }, 501);
  await unshareProspect(db, ws.id, id);
  return json({ ok: true });
}
