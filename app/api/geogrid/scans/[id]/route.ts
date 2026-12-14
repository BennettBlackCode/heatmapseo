import { getDb, json, noStore, SCAN_ID } from "@/lib/server/db";
import { scanUpsert } from "@/lib/server/d1";
import { isScanLike } from "@/tools/geogrid/scan";
import { INSTANT_NEEDS_OWN_KEY, instantAllowed, scanRefusal } from "@/lib/server/entitlements";
import { apiWorkspace } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

/** D1 rows top out at 2 MB; a 21×21 scan at depth 100 is about a quarter of that. */
const MAX_BYTES = 1_900_000;

type Ctx = RouteContext<"/api/geogrid/scans/[id]">;

export async function GET(_req: Request, ctx: Ctx) {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const { id } = await ctx.params;
  const db = await getDb();
  if (!db) return json({ error: "No database is configured" }, 501);
  if (!SCAN_ID.test(id)) return json({ error: "Not found" }, 404);
  const row = await db.prepare("SELECT data, share_token FROM scans WHERE id = ?1 AND org_id = ?2").bind(id, ws.id).first<{ data: string; share_token: string | null }>();
  if (!row) return json({ error: "Not found" }, 404);
  // The stored JSON is passed through as-is; only the share token is added beside it.
  return new Response(`{"scan":${row.data},"shareToken":${JSON.stringify(row.share_token)}}`, { headers: { "Content-Type": "application/json", ...noStore } });
}

/**
 * Create or replace a scan the browser runs. The share token lives in its own
 * column and is never touched here. A new scan on real data takes one of the
 * workspace's own key: Instant scans aren't run on the plan's included scans, so it is checked here, before any point is paid for.
 */
export async function PUT(request: Request, ctx: Ctx) {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const { id } = await ctx.params;
  const db = await getDb();
  if (!db) return json({ error: "No database is configured" }, 501);
  if (!SCAN_ID.test(id)) return json({ error: "Invalid scan id" }, 400);
  // Sample scans are generated in the browser and are not real data.
  if (id.startsWith("demo-")) return json({ error: "Demo scans are not stored" }, 400);

  const text = await request.text();
  if (text.length > MAX_BYTES) return json({ error: "Scan is too large to store" }, 413);
  let scan: unknown;
  try {
    scan = JSON.parse(text);
  } catch {
    return json({ error: "Body must be JSON" }, 400);
  }
  if (!isScanLike(scan) || scan.id !== id) return json({ error: "Body must be a scan with a matching id" }, 400);
  if (scan.lite) return json({ error: "Refusing to overwrite a scan with its summary" }, 400);

  const owner = await db.prepare("SELECT org_id FROM scans WHERE id = ?1").bind(id).first<{ org_id: string | null }>();
  if (owner && owner.org_id !== ws.id) return json({ error: "Not found" }, 404);
  if (!owner && scan.provider !== "mock") {
    // A scan the browser runs is an Instant scan (DataForSEO's live endpoint, about 3× the queued price),
    // so it runs only on the workspace's own key (or a self-host's) and isn't counted. Included scans run Standard.
    const refused = scanRefusal(ws.plan, { gridSize: scan.grid.size, units: 0, repeats: scan.schedule !== "once", used: 0, ownKey: !!ws.keys.own });
    if (refused) return json({ error: refused, upgrade: true }, 403);
    if (!instantAllowed(ws.plan, !!ws.keys.own)) return json({ error: INSTANT_NEEDS_OWN_KEY, upgrade: true }, 403);
    scan.key = ws.keys.own ? "own" : "platform";
  }
  await scanUpsert(db, ws.id, scan).run();
  return json({ ok: true });
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const { id } = await ctx.params;
  const db = await getDb();
  if (!db) return json({ error: "No database is configured" }, 501);
  if (!SCAN_ID.test(id)) return json({ error: "Not found" }, 404);
  const res = await db.prepare("DELETE FROM scans WHERE id = ?1 AND org_id = ?2").bind(id, ws.id).run();
  // A scheduled run still being collected goes with it.
  if (res.meta?.changes) await db.prepare("DELETE FROM scan_tasks WHERE scan_id = ?1 AND org_id = ?2").bind(id, ws.id).run().catch(() => undefined);
  return json({ ok: true });
}
