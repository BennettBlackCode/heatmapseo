import { json } from "@/lib/server/db";
import { MCP_CORS, OAUTH_OPEN } from "@/lib/server/gate";
import { sitePreflight, withSiteCors } from "@/lib/server/site-cors";
import { getAuth } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

/** The OAuth token endpoints, which a browser-based MCP client may call from its own origin. */
const forClients = (request: Request) => OAUTH_OPEN.test(new URL(request.url).pathname);

/** Better Auth's endpoints: sign-up, sign-in, sessions, email verification, password reset, Google, workspaces, OAuth for MCP clients. Public by design. */
async function handle(request: Request) {
  const auth = await getAuth();
  if (!auth) return json({ error: "Accounts aren't set up on this server yet (the D1 migrations need applying)." }, 503);
  if (!forClients(request)) return withSiteCors(request, await auth.handler(request));
  // These stand on what the client sends, never on who is signed in here.
  const headers = new Headers(request.headers);
  headers.delete("Cookie");
  const res = await auth.handler(new Request(request, { headers }));
  const out = new Response(res.body, res);
  for (const [name, value] of Object.entries(MCP_CORS)) out.headers.set(name, value);
  return out;
}

export const GET = handle;
export const POST = handle;

export function OPTIONS(request: Request) {
  return forClients(request) ? new Response(null, { status: 204, headers: MCP_CORS }) : sitePreflight(request);
}
