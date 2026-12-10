import { json } from "@/lib/server/db";
import { sitePreflight, withSiteCors } from "@/lib/server/site-cors";
import { getAuth } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

/** Better Auth's endpoints: sign-up, sign-in, sessions, email verification, password reset, Google, workspaces. Public by design. */
async function handle(request: Request) {
  const auth = await getAuth();
  if (!auth) return json({ error: "Accounts aren't set up on this server yet (the D1 migrations need applying)." }, 503);
  return withSiteCors(request, await auth.handler(request));
}

export const GET = handle;
export const POST = handle;
export const OPTIONS = sitePreflight;
