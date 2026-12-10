import { getCitationDb } from "@/lib/server/citations";
import { json, newShareToken, SCAN_ID } from "@/lib/server/db";
import { apiWorkspace } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

type Ctx = RouteContext<"/api/citations/runs/[id]/share">;

/** Turn the public link on. Returns the existing token if there is one, so the URL stays stable. */
export async function POST(_req: Request, ctx: Ctx) {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const { id } = await ctx.params;
  const db = await getCitationDb();
  if (!db) return json({ error: "Share links need server storage (D1)" }, 501);
  if (!SCAN_ID.test(id)) return json({ error: "Not found" }, 404);
  await db.prepare("UPDATE citation_runs SET share_token = ?1 WHERE id = ?2 AND org_id = ?3 AND share_token IS NULL").bind(newShareToken(), id, ws.id).run();
  const row = await db.prepare("SELECT share_token FROM citation_runs WHERE id = ?1 AND org_id = ?2").bind(id, ws.id).first<{ share_token: string | null }>();
  if (!row?.share_token) return json({ error: "Not found" }, 404);
  return json({ token: row.share_token });
}

/** Turn the link off. The old URL stops working at once; turning it on again makes a new one. */
export async function DELETE(_req: Request, ctx: Ctx) {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const { id } = await ctx.params;
  const db = await getCitationDb();
  if (!db) return json({ error: "Share links need server storage (D1)" }, 501);
  if (!SCAN_ID.test(id)) return json({ error: "Not found" }, 404);
  await db.prepare("UPDATE citation_runs SET share_token = NULL WHERE id = ?1 AND org_id = ?2").bind(id, ws.id).run();
  return json({ ok: true });
}
