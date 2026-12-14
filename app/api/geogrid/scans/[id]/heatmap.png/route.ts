import { getDb, json, SCAN_ID } from "@/lib/server/db";
import { heatmapPngResponse, workspaceHeatmap } from "@/lib/server/heatmap-png";
import { apiWorkspace } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

/**
 * One of the workspace's scans as a heatmap PNG, for a signed-in session or an API key
 * (`Authorization: Bearer hs_…`). `?download=1` saves it as a file. Another workspace's scan is a 404.
 */
export async function GET(req: Request, ctx: RouteContext<"/api/geogrid/scans/[id]/heatmap.png">) {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const { id } = await ctx.params;
  const db = await getDb();
  if (!db) return json({ error: "No database is configured" }, 501);
  const found = SCAN_ID.test(id) ? await workspaceHeatmap(db, ws.id, ws.plan, id) : null;
  if (!found) return json({ error: "Not found" }, 404);
  const url = new URL(req.url);
  return heatmapPngResponse(found.scan, found.orgId, found.brand, { origin: url.origin, audience: "private", download: url.searchParams.has("download") });
}
