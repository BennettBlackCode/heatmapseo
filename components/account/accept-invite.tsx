"use client";

import Link from "next/link";
import { useState } from "react";
import { authClient, authError, reloadTo } from "@/lib/auth/client";
import type { InvitationView } from "@/lib/server/invitations";
import { authButton, authGhost, AuthShell, FormNote } from "./auth-ui";

export function AcceptInvite({ invite, signedInAs }: { invite: InvitationView | null; signedInAs: string | null }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!invite || !invite.open) {
    return (
      <AuthShell title="This invitation has expired" lead="Invitations work for 48 hours. Ask for a new one.">
        <Link href="/" className={authButton}>
          Go to HeatmapSEO
        </Link>
      </AuthShell>
    );
  }

  const here = `/accept-invite/${encodeURIComponent(invite.id)}`;
  const lead = (
    <>
      {invite.inviter} invited <b className="font-semibold text-fg">{invite.email}</b> to share its scans, clients and reports.
    </>
  );

  if (!signedInAs) {
    return (
      <AuthShell title={`Join ${invite.workspace}`} lead={lead}>
        <div className="space-y-3">
          <Link href={`/sign-up?next=${encodeURIComponent(here)}&email=${encodeURIComponent(invite.email)}`} className={authButton}>
            Create an account
          </Link>
          <Link href={`/sign-in?next=${encodeURIComponent(here)}`} className={authGhost}>
            I have an account
          </Link>
        </div>
      </AuthShell>
    );
  }

  const wrongUser = signedInAs.toLowerCase() !== invite.email.toLowerCase();
  return (
    <AuthShell title={`Join ${invite.workspace}`} lead={lead}>
      <div className="space-y-4">
        {wrongUser && <FormNote>You&apos;re signed in as {signedInAs}. Sign in as {invite.email} to accept.</FormNote>}
        {error && <FormNote>{error}</FormNote>}
        {wrongUser ? (
          <button
            type="button"
            className={authGhost}
            onClick={async () => {
              await authClient.signOut().catch(() => undefined);
              reloadTo(`/sign-in?next=${encodeURIComponent(here)}`);
            }}
          >
            Switch account
          </button>
        ) : (
          <button
            type="button"
            disabled={busy}
            className={authButton}
            onClick={async () => {
              setBusy(true);
              setError(null);
              const { data, error: failed } = await authClient.organization.acceptInvitation({ invitationId: invite.id });
              if (failed) {
                setBusy(false);
                return setError(authError(failed));
              }
              const orgId = (data as { member?: { organizationId?: string } } | null)?.member?.organizationId;
              if (orgId) await authClient.organization.setActive({ organizationId: orgId });
              reloadTo("/");
            }}
          >
            {busy ? "Joining…" : `Join ${invite.workspace}`}
          </button>
        )}
      </div>
    </AuthShell>
  );
}
