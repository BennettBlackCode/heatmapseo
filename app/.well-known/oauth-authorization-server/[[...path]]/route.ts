import { MCP_CORS } from "@/lib/server/gate";
import { appOrigin, AUTH_SERVER_PATH } from "@/lib/server/oauth";
import { appEnv, getAuth } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

/**
 * The authorization server's metadata (RFC 8414), from the OAuth provider plugin. The issuer is
 * <app>/api/auth, so clients ask at …/api/auth; older ones only look at the root, and get the same.
 */
export async function GET(request: Request, ctx: RouteContext<"/.well-known/oauth-authorization-server/[[...path]]">) {
  const path = (await ctx.params).path?.join("/") ?? "";
  if (path && path !== "api/auth") return Response.json({ error: "Not found" }, { status: 404, headers: MCP_CORS });
  const auth = await getAuth();
  if (!auth) return Response.json({ error: "Accounts aren't set up on this server yet." }, { status: 503, headers: MCP_CORS });
  const res = await auth.handler(new Request(`${appOrigin(appEnv().BETTER_AUTH_URL, request.url)}/api/auth${AUTH_SERVER_PATH}`));
  const meta = (await res.json()) as Record<string, unknown>;
  // The plugin lists its introspection endpoint, which isn't served here (lib/server/auth.ts UNUSED_OAUTH).
  return Response.json(Object.fromEntries(Object.entries(meta).filter(([name]) => !name.startsWith("introspection_"))), { status: res.status, headers: MCP_CORS });
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: MCP_CORS });
}
