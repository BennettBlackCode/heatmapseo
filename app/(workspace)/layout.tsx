import { WorkspaceProvider } from "@/components/account/workspace";
import { Shell } from "@/components/shell";
import { pageWorkspace, workspaceView } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

/** Full-bleed pages (maps): sidebar plus a main area that fills the screen and never page-scrolls. */
export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const ws = await pageWorkspace();
  return (
    <WorkspaceProvider value={workspaceView(ws)}>
      <Shell fill>{children}</Shell>
    </WorkspaceProvider>
  );
}
