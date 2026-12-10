import { noStore } from "@/lib/server/db";
import { getAuditDb } from "@/lib/server/gbp-db";
import { apiWorkspace } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

/** Every audit, newest first, as summaries (score, competitor average, fixes). Stored ready-made, so nothing is parsed here. */
export async function GET() {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const db = await getAuditDb();
  if (!db) return Response.json({ error: "No database is configured" }, { status: 501, headers: noStore });
  const { results } = await db.prepare("SELECT summary FROM gbp_audits WHERE org_id = ?1 ORDER BY created_at DESC LIMIT 1000").bind(ws.id).all<{ summary: string }>();
  return new Response(`{"audits":[${results.map((r) => r.summary).join(",")}]}`, { headers: { "Content-Type": "application/json", ...noStore } });
}
