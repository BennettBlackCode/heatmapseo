import { keyFromRequest, verifyApiKey } from "@/lib/server/api-keys";
import { getSettingsDb } from "@/lib/server/app-settings";
import { billingOn } from "@/lib/server/billing-env";
import { can, lockedMessage } from "@/lib/server/entitlements";
import { MCP_CORS, mcpUnauthorized } from "@/lib/server/gate";
import { mcpHandler } from "@/lib/server/mcp/server";
import { isDemo } from "@/lib/server/tenant";
import { keyWorkspace } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

/**
 * The MCP endpoint (Streamable HTTP), for AI agents.
 *
 * Access is by API key only: `Authorization: Bearer hs_…` (or the older ol_…),
 * or `?key=…` for clients that can't send a header. Keys are made in a
 * workspace's Settings → API keys and looked up here by their SHA-256; every call
 * then acts as that workspace, with its keys, its spend cap and its data. No
 * sign-in cookie opens this route; the Worker entry lets key-shaped requests
 * through to this check (lib/server/gate.ts), and under `next dev` this is the only check.
 */
async function serve(request: Request) {
  const key = keyFromRequest(request);
  if (!key) return mcpUnauthorized();
  const db = await getSettingsDb();
  if (!db) return Response.json({ jsonrpc: "2.0", error: { code: -32002, message: "HeatmapSEO's MCP endpoint needs server storage: a D1 database with its migrations applied." }, id: null }, { status: 503, headers: MCP_CORS });
  const owner = await verifyApiKey(db, key);
  if (!owner) return mcpUnauthorized("This API key is not valid. It may have been revoked: create a new one in HeatmapSEO's Settings → API keys.");
  const ws = await keyWorkspace(db, owner.orgId);
  if (!ws) return mcpUnauthorized("This API key's workspace no longer exists.");
  if (!can(ws.plan, "agents")) return mcpUnauthorized(lockedMessage("agents", billingOn()));

  const demo = isDemo(ws.creds);
  const handler = mcpHandler({ db, origin: new URL(request.url).origin, demo, dataforseo: ws.creds.dataforseo, org: ws.id, payer: { id: ws.id, plan: ws.plan, creds: ws.creds }, creds: ws.creds, keys: ws.keys });

  const res = await handler.fetch(request, { authInfo: { token: "", clientId: owner.id, scopes: [] } });
  const out = new Response(res.body, res);
  for (const [name, value] of Object.entries(MCP_CORS)) out.headers.set(name, value);
  out.headers.set("Cache-Control", "no-store");
  return out;
}

export const POST = serve;
// The SDK answers these with 405: this endpoint is stateless, so there is no stream to open and no session to end.
export const GET = serve;
export const DELETE = serve;

/** CORS preflight for browser-based clients. It carries no key and learns nothing but the headers. */
export function OPTIONS() {
  return new Response(null, { status: 204, headers: MCP_CORS });
}
