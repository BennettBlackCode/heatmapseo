import { crossSite, getSettingsDb } from "@/lib/server/app-settings";
import { BrandingInputError } from "@/lib/branding/types";
import { billingOn } from "@/lib/server/billing-env";
import { readBranding, saveBranding } from "@/lib/server/branding";
import { json } from "@/lib/server/db";
import { can, lockedMessage } from "@/lib/server/entitlements";
import { apiWorkspace, MANAGERS } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

/** The workspace's branding. `storage` is false when there is no settings table to keep it in. */
export async function GET() {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const db = await getSettingsDb();
  return json({ branding: await readBranding(db, ws.id), storage: !!db, locked: !can(ws.plan, "branding") });
}

/** Replace the branding. Send every field: anything left out is cleared. */
export async function PUT(request: Request) {
  if (crossSite(request)) return json({ error: "Cross-site request refused" }, 403);
  const ws = await apiWorkspace(MANAGERS);
  if (ws instanceof Response) return ws;
  if (!can(ws.plan, "branding")) return json({ error: lockedMessage("branding", billingOn()), upgrade: true }, 403);
  const db = await getSettingsDb();
  if (!db) return json({ error: "Branding needs server storage: a D1 database with its migrations applied." }, 501);
  const body = (await request.json().catch(() => null)) as unknown;
  if (!body || typeof body !== "object") return json({ error: "Body must be JSON" }, 400);
  try {
    return json({ branding: await saveBranding(db, ws.id, body), storage: true });
  } catch (e) {
    if (e instanceof BrandingInputError) return json({ error: e.message }, 400);
    throw e;
  }
}
