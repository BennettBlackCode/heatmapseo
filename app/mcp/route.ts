import { keyFromRequest, verifyApiKey } from "@/lib/server/api-keys";
import { getSettingsDb } from "@/lib/server/app-settings";
import { accessTokenFromRequest, appOrigin, mcpResource, verifyAccessToken } from "@/lib/server/oauth";
import { can, lockedMessage } from "@/lib/server/entitlements";
import { carriesCredentials, MCP_CORS, mcpUnauthorized } from "@/lib/server/gate";
import { keylessRequest, mcpHandler } from "@/lib/server/mcp/server";
import { isDemo } from "@/lib/server/tenant";
import { appEnv, keyWorkspace } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

/** The most a request with no key may send: the handshake and the list requests are a few hundred bytes. */
const KEYLESS_BODY_MAX = 64 * 1024;

/**
 * The MCP endpoint (Streamable HTTP), for AI agents.
 *
 * Access is by OAuth (`Bearer hso_…`, from signing in: lib/server/oauth.ts), or by API key: `Authorization: Bearer hs_…` (or the older ol_…),
 * or `?key=…` for clients that can't send a header. Keys are made in a
 * workspace's Settings → API keys and looked up here by their SHA-256; every call
 * then acts as that workspace, with its keys, its spend cap and its data. No
 * sign-in cookie opens this route; the Worker entry lets key-shaped requests
 * through to this check (lib/server/gate.ts), and under `next dev` this is the only check.
 *
 * A request with no credentials at all may still do the handshake and list the tools (keyless, below), so MCP
 * directories can show them. A request with a key that is wrong, revoked or the wrong shape is refused as before.
 */
async function serve(request: Request) {
  const key = keyFromRequest(request);
  const token = key ? null : accessTokenFromRequest(request);
  if (!key && !token) return keyless(request);
  const db = await getSettingsDb();
  if (!db) return Response.json({ jsonrpc: "2.0", error: { code: -32002, message: "HeatmapSEO's MCP endpoint needs server storage: a D1 database with its migrations applied." }, id: null }, { status: 503, headers: MCP_CORS });
  // A client that sent a key is told about the key, not to sign in.
  let caller: { id: string; orgId: string };
  if (token) {
    const grant = await verifyAccessToken(db, token, mcpResource(appOrigin(appEnv().BETTER_AUTH_URL, request.url)));
    if (!grant) return mcpUnauthorized(request, "This sign-in has ended. Connect HeatmapSEO again.");
    caller = { id: grant.clientId, orgId: grant.orgId };
  } else {
    const owner = await verifyApiKey(db, key);
    if (!owner) return mcpUnauthorized(null, "This API key is not valid. It may have been revoked: create a new one in HeatmapSEO's Settings → API keys.");
    caller = owner;
  }
  const ws = await keyWorkspace(db, caller.orgId);
  if (!ws) return mcpUnauthorized(token ? request : null, "This workspace no longer exists.");
  if (!can(ws.plan, "agents")) {
    // Signing in again wouldn't help, and a 401 asks for exactly that. The tools say what would.
    if (token) return finish(await mcpHandler(null, lockedMessage("agents")).fetch(request));
    return mcpUnauthorized(null, lockedMessage("agents"));
  }

  const demo = isDemo(ws.creds);
  const handler = mcpHandler({ db, origin: new URL(request.url).origin, demo, dataforseo: ws.creds.dataforseo, org: ws.id, payer: { id: ws.id, plan: ws.plan, creds: ws.creds }, creds: ws.creds, keys: ws.keys });
  return finish(await handler.fetch(request, { authInfo: { token: "", clientId: caller.id, scopes: [] } }));
}

/**
 * No key. A POST that carries no credentials at all and asks only for the handshake or the lists (KEYLESS_METHODS in
 * lib/server/mcp/server.ts) is answered by the same server with no workspace behind it: it reads nothing from the
 * database, so no workspace's data, names or counts can show. Anything else, a tool call above all, gets the 401
 * with WWW-Authenticate that tells the client to send a key.
 */
async function keyless(request: Request) {
  if (request.method !== "POST" || carriesCredentials(request)) return mcpUnauthorized(request);
  const text = await request.text().catch(() => "");
  if (text.length > KEYLESS_BODY_MAX) return mcpUnauthorized(request);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return mcpUnauthorized(request);
  }
  if (!keylessRequest(body)) return mcpUnauthorized(request);
  const headers = new Headers(request.headers);
  headers.delete("Content-Length");
  return finish(await mcpHandler(null).fetch(new Request(request.url, { method: "POST", headers, body: text })));
}

function finish(res: Response) {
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
