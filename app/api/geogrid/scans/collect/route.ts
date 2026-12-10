import { nudgeScheduler } from "@/lib/server/scheduler-nudge";
import { apiWorkspace } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

/**
 * Collect queued results now instead of at the next cron tick. The scan page
 * calls this while a server-run scan is on screen, so results land as soon as
 * DataForSEO has them. Ticks hold a lock, so overlapping calls do nothing extra.
 */
export async function POST() {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const report = await nudgeScheduler();
  return Response.json({ collected: report?.collected ?? 0, finished: report?.finished ?? [] }, { headers: { "Cache-Control": "no-store" } });
}
