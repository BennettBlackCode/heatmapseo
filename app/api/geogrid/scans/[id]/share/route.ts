import { getDb, json, newShareToken, SCAN_ID } from "@/lib/server/db";
import type { D1 } from "@/lib/server/d1";
import { ensureToken, portalToken, readPortal, savePortal } from "@/lib/server/portal";
import { apiWorkspace } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

type Ctx = RouteContext<"/api/geogrid/scans/[id]/share">;

/**
 * Share links for a scan. `?scope=all` is the business's link instead: one page with
 * the newest scan of every keyword of this scan's business (lib/server/share.ts).
 */
const allScope = (req: Request) => new URL(req.url).searchParams.get("scope") === "all";

async function setup(ctx: Ctx) {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const { id } = await ctx.params;
  const db = await getDb();
  if (!db) return json({ error: "Share links need server storage (D1)" }, 501);
  if (!SCAN_ID.test(id)) return json({ error: "Not found" }, 404);
  return { ws, id, db };
}

async function businessKey(db: D1, id: string, orgId: string) {
  return (await db.prepare("SELECT business_key FROM scans WHERE id = ?1 AND org_id = ?2").bind(id, orgId).first<{ business_key: string }>())?.business_key ?? null;
}

/** The business link is the client's portal: switched off there, it reads as off here too. */
async function allToken(db: D1, orgId: string, key: string) {
  const token = await portalToken(db, orgId, key);
  return token && (await readPortal(db, orgId, key)).on ? token : null;
}

/** Both links' state: `{ token, allToken }`, each null while off. */
export async function GET(_req: Request, ctx: Ctx) {
  const s = await setup(ctx);
  if (s instanceof Response) return s;
  const row = await s.db.prepare("SELECT share_token, business_key FROM scans WHERE id = ?1 AND org_id = ?2").bind(s.id, s.ws.id).first<{ share_token: string | null; business_key: string }>();
  if (!row) return json({ error: "Not found" }, 404);
  return json({ token: row.share_token, allToken: await allToken(s.db, s.ws.id, row.business_key).catch(() => null) });
}

/** Turn a link on. Returns the existing token if there is one, so the URL stays stable. */
export async function POST(req: Request, ctx: Ctx) {
  const s = await setup(ctx);
  if (s instanceof Response) return s;
  const { ws, id, db } = s;
  if (allScope(req)) {
    const key = await businessKey(db, id, ws.id);
    if (!key) return json({ error: "Not found" }, 404);
    await ensureToken(db, ws.id, key, newShareToken());
    const portal = await readPortal(db, ws.id, key);
    if (!portal.on) await savePortal(db, ws.id, key, { ...portal, on: true });
    return json({ token: await allToken(db, ws.id, key) });
  }
  // Only sets a token where there is none; a second click can't rotate a link that's already out.
  await db.prepare("UPDATE scans SET share_token = ?1 WHERE id = ?2 AND org_id = ?3 AND share_token IS NULL").bind(newShareToken(), id, ws.id).run();
  const row = await db.prepare("SELECT share_token FROM scans WHERE id = ?1 AND org_id = ?2").bind(id, ws.id).first<{ share_token: string | null }>();
  if (!row?.share_token) return json({ error: "Not found" }, 404);
  return json({ token: row.share_token });
}

/** Turn a link off. The old URL stops working at once; turning it on again makes a new one. */
export async function DELETE(req: Request, ctx: Ctx) {
  const s = await setup(ctx);
  if (s instanceof Response) return s;
  const { ws, id, db } = s;
  if (allScope(req)) {
    const key = await businessKey(db, id, ws.id);
    if (key) await db.prepare("DELETE FROM business_shares WHERE org_id = ?1 AND business_key = ?2").bind(ws.id, key).run();
    return json({ ok: true });
  }
  await db.prepare("UPDATE scans SET share_token = NULL WHERE id = ?1 AND org_id = ?2").bind(id, ws.id).run();
  return json({ ok: true });
}
