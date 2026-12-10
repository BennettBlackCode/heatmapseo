import { json, noStore, SCAN_ID } from "@/lib/server/db";
import { getAuditDb } from "@/lib/server/gbp-db";
import { apiWorkspace } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

type Ctx = RouteContext<"/api/gbp-audit/audits/[id]">;

export async function GET(_req: Request, ctx: Ctx) {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const { id } = await ctx.params;
  const db = await getAuditDb();
  if (!db) return json({ error: "No database is configured" }, 501);
  if (!SCAN_ID.test(id)) return json({ error: "Not found" }, 404);
  const row = await db.prepare("SELECT data, share_token FROM gbp_audits WHERE id = ?1 AND org_id = ?2").bind(id, ws.id).first<{ data: string; share_token: string | null }>();
  if (!row) return json({ error: "Not found" }, 404);
  // The stored JSON is passed through as-is; only the share token is added beside it.
  return new Response(`{"audit":${row.data},"shareToken":${JSON.stringify(row.share_token)}}`, { headers: { "Content-Type": "application/json", ...noStore } });
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const { id } = await ctx.params;
  const db = await getAuditDb();
  if (!db) return json({ error: "No database is configured" }, 501);
  if (!SCAN_ID.test(id)) return json({ error: "Not found" }, 404);
  await db.prepare("DELETE FROM gbp_audits WHERE id = ?1 AND org_id = ?2").bind(id, ws.id).run();
  return json({ ok: true });
}
