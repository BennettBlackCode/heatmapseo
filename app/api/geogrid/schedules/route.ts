import { billingOn } from "@/lib/server/billing-env";
import { json, SCAN_ID } from "@/lib/server/db";
import { getScheduleDb, listSchedules, saveSchedule } from "@/lib/server/schedules";
import { activePoints, GRID_SIZES } from "@/tools/geogrid/grid";
import { DEFAULT_ZOOM } from "@/tools/geogrid/providers/provider";
import { isRepeatRule, isTimeZone } from "@/tools/geogrid/schedule";
import type { Business, GridSpec } from "@/tools/geogrid/types";
import { can, lockedMessage, scheduleRefusal } from "@/lib/server/entitlements";
import { activeSchedules } from "@/lib/server/tenant";
import { apiWorkspace } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

const NO_DB = "Repeating scans need server storage (a D1 database with its migrations applied)";

/** Every repeat rule: which business + keyword, how often, when next. */
export async function GET() {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const db = await getScheduleDb();
  if (!db) return json({ error: NO_DB }, 501);
  return json({ schedules: await listSchedules(db, ws.id) });
}

const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

function validGrid(g: Partial<GridSpec> | undefined): g is GridSpec {
  if (!g || !g.center || !Array.isArray(g.disabled)) return false;
  if ((g.shape !== "square" && g.shape !== "circle") || !GRID_SIZES.includes(g.size ?? 0)) return false;
  if (!finite(g.spacing) || g.spacing <= 0 || g.spacing > 50 || (g.unit !== "km" && g.unit !== "mi")) return false;
  if (!finite(g.center.lat) || !finite(g.center.lng) || Math.abs(g.center.lat) > 90 || Math.abs(g.center.lng) > 180) return false;
  return g.disabled.length <= 441 && g.disabled.every((i) => Number.isInteger(i));
}

/**
 * Make a business + keyword repeat, or change how it repeats: there is one rule
 * per business + keyword. The scan the user just started is its first run; the
 * cron trigger makes the rest.
 */
export async function POST(request: Request) {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const db = await getScheduleDb();
  if (!db) return json({ error: NO_DB }, 501);
  let body: { business?: Partial<Business>; keyword?: unknown; grid?: Partial<GridSpec>; depth?: unknown; zoom?: unknown; rule?: unknown; scanId?: unknown; sources?: unknown; device?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return json({ error: "Body must be JSON" }, 400);
  }
  const { business, grid, rule } = body;
  const keyword = typeof body.keyword === "string" ? body.keyword.trim().slice(0, 700) : "";
  if (!business || typeof business.id !== "string" || !business.id || typeof business.name !== "string" || !finite(business.lat) || !finite(business.lng)) return json({ error: "A business with an id, name and location is required" }, 400);
  if (!keyword) return json({ error: "A keyword is required" }, 400);
  if (!validGrid(grid) || !activePoints(grid).length) return json({ error: "A valid grid is required" }, 400);
  if (!isRepeatRule(rule)) return json({ error: "A repeat rule is required" }, 400);

  const tz = isTimeZone(rule.tz) ? rule.tz : "UTC";
  const depth = Math.min(100, Math.max(1, Math.round(Number(body.depth) || 20)));
  const zoom = Math.min(21, Math.max(3, Math.round(Number(body.zoom) || DEFAULT_ZOOM)));
  const scanId = typeof body.scanId === "string" && SCAN_ID.test(body.scanId) ? body.scanId : null;

  // Changing an existing rule never counts against the limit; adding one does.
  const existing = await db.prepare("SELECT active FROM schedules WHERE org_id = ?1 AND business_key = ?2 AND keyword = ?3").bind(ws.id, business.id, keyword).first<{ active: number }>();
  const refused = existing?.active ? (can(ws.plan, "schedules") ? null : lockedMessage("schedules", billingOn())) : scheduleRefusal(ws.plan, await activeSchedules(db, ws.id), billingOn());
  if (refused) return json({ error: refused, upgrade: !can(ws.plan, "schedules") }, 403);

  const schedule = await saveSchedule(db, ws.id, { business: business as Business, keyword, grid, depth, zoom, rule, tz, scanId, sources: ["maps"], device: "mobile" });
  if (!schedule) return json({ error: "Couldn't save the schedule" }, 500);
  return json({ schedule });
}
