import { listApiKeys, revokeApiKey } from "@/lib/server/api-keys";
import { crossSite, getSettingsDb } from "@/lib/server/app-settings";
import { json } from "@/lib/server/db";
import { apiWorkspace, MANAGERS } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

/** Revoke one of the workspace's keys. It stops working at once: the next request that carries it is turned away. */
export async function DELETE(request: Request, ctx: RouteContext<"/api/settings/api-keys/[id]">) {
  const { id } = await ctx.params;
  if (crossSite(request)) return json({ error: "Cross-site request refused" }, 403);
  const ws = await apiWorkspace(MANAGERS);
  if (ws instanceof Response) return ws;
  const db = await getSettingsDb();
  if (!db) return json({ error: "No database is configured" }, 501);
  if (!/^[a-f0-9]{12}$/.test(id) || !(await revokeApiKey(db, ws.id, id))) return json({ error: "Not found" }, 404);
  return json({ apiKeys: await listApiKeys(db, ws.id) });
}
