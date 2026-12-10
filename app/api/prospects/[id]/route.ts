import { json } from "@/lib/server/db";
import { deleteProspect, getProspect, prospectBundle } from "@/lib/server/prospects";
import { getProspectDb, NO_PROSPECTS_DB } from "@/lib/server/prospects-db";
import { apiWorkspace } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

type Ctx = RouteContext<"/api/prospects/[id]">;

/** The report with its scans and audit in full. */
export async function GET(_req: Request, ctx: Ctx) {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const { id } = await ctx.params;
  const db = await getProspectDb();
  if (!db) return json({ error: NO_PROSPECTS_DB }, 501);
  const prospect = await getProspect(db, ws.id, id);
  if (!prospect) return json({ error: "Not found" }, 404);
  return json(await prospectBundle(db, ws.id, prospect));
}

/** Delete the report. Its scans and audit stay. */
export async function DELETE(_req: Request, ctx: Ctx) {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const { id } = await ctx.params;
  const db = await getProspectDb();
  if (!db) return json({ error: NO_PROSPECTS_DB }, 501);
  await deleteProspect(db, ws.id, id);
  return json({ ok: true });
}
