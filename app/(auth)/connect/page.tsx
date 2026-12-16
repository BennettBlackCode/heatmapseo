import type { Metadata } from "next";
import { ConnectApp } from "@/components/account/connect-app";
import { can, lockedMessage } from "@/lib/server/entitlements";
import { clientView, resumeAuthorize } from "@/lib/server/oauth";
import { MANAGERS, pageWorkspace } from "@/lib/server/workspace";

export const metadata: Metadata = { title: "Connect an app · HeatmapSEO" };
export const dynamic = "force-dynamic";

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/**
 * "Claude wants to connect": where the OAuth provider sends a signed-in person to agree (lib/server/auth.ts).
 * The query is the provider's signed request, and the provider checks it again when the answer is posted.
 */
export default async function ConnectPage(props: PageProps<"/connect">) {
  const q = await props.searchParams;
  const ws = await pageWorkspace();
  const app = one(q.sig) ? await clientView(ws.db, one(q.client_id), one(q.redirect_uri)) : null;
  return <ConnectApp app={app} workspace={ws.name} email={ws.user.email} allowed={MANAGERS.includes(ws.role)} locked={can(ws.plan, "agents") ? null : lockedMessage("agents")} again={resumeAuthorize(q) ?? "/"} />;
}
