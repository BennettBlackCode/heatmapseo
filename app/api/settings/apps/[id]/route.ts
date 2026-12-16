import { crossSite, getSettingsDb } from "@/lib/server/app-settings";
import { json } from "@/lib/server/db";
import { disconnectApp, listConnectedApps } from "@/lib/server/oauth";
import { apiWorkspace, MANAGERS } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

/** Disconnect an app that signed in to this workspace over OAuth. Its tokens stop working at once. */
export async function DELETE(request: Request, ctx: RouteContext<"/api/settings/apps/[id]">) {
  const { id } = await ctx.params;
  if (crossSite(request)) return json({ error: "Cross-site request refused" }, 403);
  const ws = await apiWorkspace(MANAGERS);
  if (ws instanceof Response) return ws;
  const db = await getSettingsDb();
  if (!db) return json({ error: "No database is configured" }, 501);
  if (!(await disconnectApp(db, ws.id, id))) return json({ error: "Not found" }, 404);
  return json({ apps: await listConnectedApps(db, ws.id) });
}
