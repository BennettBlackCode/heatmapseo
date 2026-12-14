import { billingOn } from "@/lib/server/billing-env";
import { json, SCAN_ID } from "@/lib/server/db";
import { deleteSchedule, getScheduleDb, setScheduleActive } from "@/lib/server/schedules";
import { can, scheduleRefusal } from "@/lib/server/entitlements";
import { activeSchedules } from "@/lib/server/tenant";
import { apiWorkspace } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

type Ctx = RouteContext<"/api/geogrid/schedules/[id]">;

/** Pause or resume: `{ "active": false | true }`. Resuming picks the next run from now, so nothing missed is made up. */
export async function PATCH(request: Request, ctx: Ctx) {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const { id } = await ctx.params;
  const db = await getScheduleDb();
  if (!db) return json({ error: "No database is configured" }, 501);
  if (!SCAN_ID.test(id)) return json({ error: "Not found" }, 404);
  const body = (await request.json().catch(() => null)) as { active?: unknown } | null;
  if (typeof body?.active !== "boolean") return json({ error: "`active` must be true or false" }, 400);

  if (body.active) {
    const current = await db.prepare("SELECT active FROM schedules WHERE id = ?1 AND org_id = ?2").bind(id, ws.id).first<{ active: number }>();
    const refused = current && !current.active ? scheduleRefusal(ws.plan, await activeSchedules(db, ws.id), billingOn()) : null;
    if (refused) return json({ error: refused, upgrade: !can(ws.plan, "schedules") }, 403);
  }
  const schedule = await setScheduleActive(db, ws.id, id, body.active);
  if (!schedule) return json({ error: "Not found" }, 404);
  return json({ schedule });
}

/** Stop repeating. Scans already made stay, and a run that is being collected still finishes. */
export async function DELETE(_req: Request, ctx: Ctx) {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const { id } = await ctx.params;
  const db = await getScheduleDb();
  if (!db) return json({ error: "No database is configured" }, 501);
  if (!SCAN_ID.test(id)) return json({ error: "Not found" }, 404);
  await deleteSchedule(db, ws.id, id);
  return json({ ok: true });
}
