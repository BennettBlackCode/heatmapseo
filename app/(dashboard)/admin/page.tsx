import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdminView } from "@/components/account/admin";
import { listWorkspaces } from "@/lib/server/admin";
import { legacyClaimable } from "@/lib/server/tenant";
import { isAdminEmail, pageWorkspace } from "@/lib/server/workspace";

export const metadata: Metadata = { title: "Admin · HeatmapSEO" };
export const dynamic = "force-dynamic";

/** Admins only (ADMIN_EMAILS). Everyone else gets a 404. */
export default async function AdminPage() {
  const ws = await pageWorkspace();
  if (!isAdminEmail(ws.user.email)) notFound();
  const [workspaces, claimable] = await Promise.all([listWorkspaces(ws.db), legacyClaimable(ws.db)]);
  return <AdminView workspaces={workspaces} claimable={claimable} current={ws.id} plans={ws.plan !== "selfhost"} />;
}
