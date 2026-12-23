import { getDb, json, noStore, SCAN_ID } from "@/lib/server/db";
import { scanUpsert } from "@/lib/server/d1";
import { isScanLike } from "@/tools/geogrid/scan";
import { scanRefusal } from "@/lib/server/entitlements";
import { checkpoint } from "@/lib/server/instant";
import type { Scan } from "@/tools/geogrid/types";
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

/** Save progress. Only POST /scans can authorize Instant batches on an included scan. */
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

  const owner = await db.prepare("SELECT data FROM scans WHERE id = ?1 AND org_id = ?2").bind(id, ws.id).first<{ data: string }>();
  if (owner) {
    const stored = JSON.parse(owner.data) as Scan;
    if (stored.queued) return json({ error: "The server is still collecting this scan." }, 409);
    const saved = checkpoint(stored, scan);
    if (!saved) return json({ error: "This update would discard completed points. Reload the scan." }, 409);
    await scanUpsert(db, ws.id, saved).run();
  } else {
    if (await db.prepare("SELECT 1 FROM scans WHERE id = ?1").bind(id).first()) return json({ error: "Not found" }, 404);
    // Demo and browser-storage imports never grant access to a hosted key.
    if (scan.provider !== "mock") {
      if (!ws.keys.own && ws.plan !== "selfhost") return json({ error: "Start a new scan before saving results." }, 403);
      const refused = scanRefusal(ws.plan, { gridSize: scan.grid.size, units: 0, repeats: scan.schedule !== "once", used: 0, ownKey: !!ws.keys.own });
      if (refused) return json({ error: refused, upgrade: true }, 403);
    }
    scan.key = scan.provider === "mock" ? undefined : ws.keys.own ? "own" : "platform";
    await scanUpsert(db, ws.id, scan).run();
  }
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
