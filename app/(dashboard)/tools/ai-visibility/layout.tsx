import { UpgradePrompt } from "@/components/account/upgrade";
import { can } from "@/lib/server/entitlements";
import { pageWorkspace } from "@/lib/server/workspace";

/** The tool, or an upgrade prompt on a plan without it. The routes refuse it too. */
export default async function Layout({ children }: { children: React.ReactNode }) {
  const ws = await pageWorkspace();
  return can(ws.plan, "ai-visibility") ? children : <UpgradePrompt feature="ai-visibility" />;
}
