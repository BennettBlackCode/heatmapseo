import { advanceRun, getCitationDb, NO_DB } from "@/lib/server/citations";
import { json, SCAN_ID } from "@/lib/server/db";
import { getCitationProvider } from "@/tools/citations/providers";
import { apiWorkspace } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

/**
 * Do the next slice of a check and return where it stands.
 *
 * Why slices: a check makes more outgoing requests than one Worker invocation
 * may (about 30 searches, then a page read per listing), and its searches wait
 * in DataForSEO's queue for a couple of minutes. Each call does a bounded step
 * and returns; the page calls this in a loop, waiting `waitMs` between calls.
 * Safe to call from several places at once: a step leases the row first.
 */
export async function POST(_req: Request, ctx: RouteContext<"/api/citations/runs/[id]/advance">) {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const { id } = await ctx.params;
  const db = await getCitationDb();
  if (!db) return json({ error: NO_DB }, 501);
  if (!SCAN_ID.test(id)) return json({ error: "Not found" }, 404);
  try {
    const step = await advanceRun(db, ws.id, getCitationProvider(ws.creds), id);
    return step ? json(step) : json({ error: "Not found" }, 404);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "The check couldn't continue" }, 502);
  }
}
