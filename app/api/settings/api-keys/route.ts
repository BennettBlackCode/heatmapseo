import { createApiKey, listApiKeys, MAX_KEYS } from "@/lib/server/api-keys";
import { crossSite, getSettingsDb } from "@/lib/server/app-settings";
import { billingOn } from "@/lib/server/billing-env";
import { json } from "@/lib/server/db";
import { can, lockedMessage } from "@/lib/server/entitlements";
import { apiWorkspace, MANAGERS } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

/**
 * Make an API key for the MCP endpoint. It acts as this workspace. The
 * response is the only time the key is ever sent: the database keeps its
 * SHA-256, not the key.
 */
export async function POST(request: Request) {
  if (crossSite(request)) return json({ error: "Cross-site request refused" }, 403);
  const ws = await apiWorkspace(MANAGERS);
  if (ws instanceof Response) return ws;
  if (!can(ws.plan, "agents")) return json({ error: lockedMessage("agents", billingOn()), upgrade: true }, 403);
  const db = await getSettingsDb();
  if (!db) return json({ error: "API keys need server storage: a D1 database with its migrations applied." }, 501);
  const body = (await request.json().catch(() => null)) as { name?: unknown } | null;
  if ((await listApiKeys(db, ws.id)).length >= MAX_KEYS) return json({ error: `That's the limit of ${MAX_KEYS} keys. Revoke one first.` }, 409);
  const made = await createApiKey(db, ws.id, typeof body?.name === "string" ? body.name : "");
  return json({ key: made.key, info: made.info, apiKeys: await listApiKeys(db, ws.id) });
}
