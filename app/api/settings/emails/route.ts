import { crossSite } from "@/lib/server/app-settings";
import { billingEnv } from "@/lib/server/billing-env";
import { json } from "@/lib/server/db";
import { DEFAULT_TZ, hosted } from "@/lib/server/lifecycle";
import { apiWorkspace } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

export interface EmailPrefs {
  /** The weekly client update is on. */
  weekly: boolean;
  /** 0 = Sunday … 6 = Saturday. */
  weeklyDay: number;
  tz: string;
  /** Product tips for new Free accounts. Only offered on the hosted app. */
  tips: boolean;
  hosted: boolean;
}

/** The signed-in person's emails for this workspace. */
export async function GET() {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const row = await ws.db.prepare("SELECT weekly, weekly_day, tz FROM email_prefs WHERE user_id = ?1 AND org_id = ?2").bind(ws.user.id, ws.id).first<{ weekly: number; weekly_day: number; tz: string | null }>();
  const off = await ws.db.prepare("SELECT 1 FROM email_optouts WHERE user_id = ?1 AND kind = 'tips'").bind(ws.user.id).first();
  return json({ weekly: row ? !!row.weekly : true, weeklyDay: row?.weekly_day ?? 1, tz: row?.tz ?? DEFAULT_TZ, tips: !off, hosted: hosted(billingEnv()) } satisfies EmailPrefs);
}

/** Save `{ weekly, weeklyDay, tz, tips }`. */
export async function PUT(request: Request) {
  if (crossSite(request)) return json({ error: "Cross-site request refused" }, 403);
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const body = (await request.json().catch(() => null)) as Partial<EmailPrefs> | null;
  if (!body) return json({ error: "Send JSON" }, 400);
  const day = Number.isInteger(body.weeklyDay) && body.weeklyDay! >= 0 && body.weeklyDay! <= 6 ? body.weeklyDay! : 1;
  let tz = typeof body.tz === "string" ? body.tz.slice(0, 64) : DEFAULT_TZ;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
  } catch {
    tz = DEFAULT_TZ;
  }
  const now = new Date().toISOString();
  await ws.db.batch([
    ws.db
      .prepare("INSERT INTO email_prefs (user_id, org_id, weekly, weekly_day, tz) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT (user_id, org_id) DO UPDATE SET weekly = ?3, weekly_day = ?4, tz = ?5")
      .bind(ws.user.id, ws.id, body.weekly === false ? 0 : 1, day, tz),
    body.tips === false
      ? ws.db.prepare("INSERT OR IGNORE INTO email_optouts (user_id, kind, at) VALUES (?1, 'tips', ?2)").bind(ws.user.id, now)
      : ws.db.prepare("DELETE FROM email_optouts WHERE user_id = ?1 AND kind = 'tips'").bind(ws.user.id),
  ]);
  return json({ ok: true });
}
