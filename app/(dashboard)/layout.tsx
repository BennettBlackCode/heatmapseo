import { WorkspaceProvider } from "@/components/account/workspace";
import { Shell } from "@/components/shell";
import { pageWorkspace, workspaceView } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const ws = await pageWorkspace();
  return (
    <WorkspaceProvider value={workspaceView(ws)}>
      <Shell>{children}</Shell>
    </WorkspaceProvider>
  );
}
