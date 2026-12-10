import type { Metadata } from "next";
import { AcceptInvite } from "@/components/account/accept-invite";
import { invitationView } from "@/lib/server/invitations";
import { currentSession, getAuthDb } from "@/lib/server/workspace";

export const metadata: Metadata = { title: "Join a workspace · HeatmapSEO" };
export const dynamic = "force-dynamic";

export default async function AcceptInvitePage(props: PageProps<"/accept-invite/[id]">) {
  const { id } = await props.params;
  const db = await getAuthDb();
  const invite = db ? await invitationView(db, id) : null;
  const session = await currentSession();
  return <AcceptInvite invite={invite} signedInAs={session?.user.emailVerified ? session.user.email : null} />;
}
