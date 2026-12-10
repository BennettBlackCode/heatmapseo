import { crossSite, getSettingsDb, settingsStatus } from "@/lib/server/app-settings";
import { json } from "@/lib/server/db";
import { CAP_ROW, DEMO_ROW, deleteSettings, putSetting } from "@/lib/server/settings";
import { apiWorkspace, isAdminEmail, MANAGERS, reloadWorkspace } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

const NO_DB = "Settings need server storage: a D1 database with its migrations applied.";

/** Everything the Settings page shows for this workspace. Keys come back masked, never whole. */
export async function GET() {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  return json(await settingsStatus(ws));
}

/** Change the workspace's monthly spend cap (`capUsd`: a number, or null for none) or the demo-data switch (`demo`: admins only to turn on). */
export async function PATCH(request: Request) {
  if (crossSite(request)) return json({ error: "Cross-site request refused" }, 403);
  const ws = await apiWorkspace(MANAGERS);
  if (ws instanceof Response) return ws;
  const db = await getSettingsDb();
  if (!db) return json({ error: NO_DB }, 501);
  const body = (await request.json().catch(() => null)) as { capUsd?: unknown; demo?: unknown } | null;
  if (!body || typeof body !== "object") return json({ error: "Body must be JSON" }, 400);

  if ("capUsd" in body) {
    if (body.capUsd === null) await deleteSettings(db, ws.id, [CAP_ROW]).run();
    else if (typeof body.capUsd === "number" && Number.isFinite(body.capUsd) && body.capUsd >= 0 && body.capUsd <= 100_000) await putSetting(db, ws.id, CAP_ROW, String(+body.capUsd.toFixed(2))).run();
    else return json({ error: "The cap must be a dollar amount, or empty for no cap." }, 400);
  }
  if ("demo" in body) {
    if (typeof body.demo !== "boolean") return json({ error: "`demo` must be true or false" }, 400);
    // Turning demo data on is for admins (screenshots, trying things); anyone can turn it off.
    if (body.demo && !isAdminEmail(ws.user.email)) return json({ error: "Only an admin can turn on demo data." }, 403);
    if (body.demo) await putSetting(db, ws.id, DEMO_ROW, "1").run();
    else await deleteSettings(db, ws.id, [DEMO_ROW]).run();
  }
  return json(await settingsStatus(await reloadWorkspace(ws)));
}
