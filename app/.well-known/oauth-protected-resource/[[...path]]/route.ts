import { MCP_CORS } from "@/lib/server/gate";
import { appOrigin, protectedResource } from "@/lib/server/oauth";
import { appEnv } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

/** Where an MCP client learns how to sign in to /mcp (RFC 9728). Asked for at the root and at …/mcp. */
export async function GET(request: Request, ctx: RouteContext<"/.well-known/oauth-protected-resource/[[...path]]">) {
  const path = (await ctx.params).path?.join("/") ?? "";
  if (path && path !== "mcp") return Response.json({ error: "Not found" }, { status: 404, headers: MCP_CORS });
  return Response.json(protectedResource(appOrigin(appEnv().BETTER_AUTH_URL, request.url)), { headers: MCP_CORS });
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: MCP_CORS });
}
