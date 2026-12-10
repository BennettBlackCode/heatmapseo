import { getDb } from "@/lib/server/db";
import { getScheduleDb } from "@/lib/server/schedules";
import { placesKey } from "@/tools/geogrid/places";
import { getProvider } from "@/tools/geogrid/providers";
import { can } from "@/lib/server/entitlements";
import { apiWorkspace, workspaceView } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

/**
 * What the UI needs to know: real or demo rank data for this workspace,
 * whether scans are kept on the server (D1) or in the browser, whether scans
 * can repeat (the schedules tables exist and the plan has them), and the
 * workspace's plan and limits. Never returns credentials.
 */
export async function GET() {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const queue = !!(await getScheduleDb());
  const repeat = queue && can(ws.plan, "schedules");
  return Response.json({ provider: getProvider(ws.creds).id, autocomplete: !!placesKey(ws.creds), storage: (await getDb()) ? "d1" : "browser", repeat, queue, workspace: workspaceView(ws) }, { headers: { "Cache-Control": "no-store" } });
}
