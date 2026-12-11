import { createHmac } from "node:crypto";
import { json } from "@/lib/server/db";
import { apiWorkspace } from "@/lib/server/workspace";
import { sitePreflight, withSiteCors } from "@/lib/server/site-cors";
import { envOnly } from "@/tools/geogrid/providers";

export const dynamic = "force-dynamic";

/**
 * The support chat (a Chatwoot website inbox) for the signed-in user. The identity is signed with the
 * inbox's HMAC token, so the chat skips the email form and nobody can pose as another customer.
 * When the chat isn't set up (CHATWOOT_URL, CHATWOOT_WEBSITE_TOKEN and CHATWOOT_HMAC_TOKEN), it answers
 * `{ enabled: false }` and the app hides the bubble.
 */
export const OPTIONS = sitePreflight;

export async function GET(request: Request) {
  return withSiteCors(request, await identity());
}

async function identity(): Promise<Response> {
  const baseUrl = envOnly("CHATWOOT_URL");
  const websiteToken = envOnly("CHATWOOT_WEBSITE_TOKEN");
  const hmacToken = envOnly("CHATWOOT_HMAC_TOKEN");
  if (!baseUrl || !websiteToken || !hmacToken) return json({ enabled: false });
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const { id, email, name } = ws.user;
  return json({
    enabled: true,
    baseUrl,
    websiteToken,
    identifier: id,
    identifierHash: createHmac("sha256", hmacToken).update(id).digest("hex"),
    email,
    name: name || undefined,
    // Shown beside the chat in the inbox, so support knows which workspace and plan without asking.
    // account_email too: Chatwoot drops `email` when another product's chat already has that address.
    attributes: { account_email: email, workspace: ws.name, workspace_id: ws.id, plan: ws.plan, role: ws.role },
  });
}
