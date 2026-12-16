"use client";

import Link from "next/link";
import { useState } from "react";
import { authClient, reloadTo } from "@/lib/auth/client";
import type { ClientView } from "@/lib/server/oauth";
import { authButton, authGhost, authLink, AuthShell, FormNote } from "./auth-ui";

const CAN = ["Read your clients, scans, audits and reports", "Run scans and audits, which can spend your DataForSEO credit", "Add and change clients, schedules and client portals"];

/** Agree to let an app (Claude, ChatGPT) act in this workspace, or don't. `again`: the same request from the start, for another account. */
export function ConnectApp({ app, workspace, email, allowed, locked, again }: { app: ClientView | null; workspace: string; email: string; allowed: boolean; locked: string | null; again: string }) {
  const [busy, setBusy] = useState<"yes" | "no" | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!app) {
    return (
      <AuthShell title="This request has expired" lead="Go back to the app you were connecting and try again.">
        <Link href="/" className={authButton}>
          Go to HeatmapSEO
        </Link>
      </AuthShell>
    );
  }

  const answer = async (accept: boolean) => {
    setBusy(accept ? "yes" : "no");
    setError(null);
    try {
      const res = await fetch("/api/auth/oauth2/consent", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accept, oauth_query: window.location.search.slice(1) }) });
      const body = (await res.json().catch(() => null)) as { url?: string; message?: string } | null;
      if (res.ok && body?.url) {
        window.location.href = body.url;
        return;
      }
      setError(body?.message ?? `This request has expired. Go back to ${app.name} and try again.`);
    } catch {
      setError("That didn't work. Check your connection and try again.");
    }
    setBusy(null);
  };

  return (
    <AuthShell
      title={`Connect ${app.name}`}
      lead={
        <>
          {app.name} will be able to use HeatmapSEO in <b className="font-semibold text-fg">{workspace}</b>.
        </>
      }
      foot={
        <>
          Signed in as {email}.{" "}
          <button
            type="button"
            className={authLink}
            onClick={async () => {
              await authClient.signOut().catch(() => undefined);
              reloadTo(`/sign-in?next=${encodeURIComponent(again)}`);
            }}
          >
            Switch account
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <ul className="space-y-2.5 text-small font-medium">
          {CAN.map((line) => (
            <li key={line} className="flex gap-2.5">
              <span aria-hidden="true" className="mt-[7px] size-1.5 shrink-0 rounded-full bg-fg" />
              {line}
            </li>
          ))}
        </ul>
        <p className="text-small font-medium text-fg-muted">
          You&apos;ll go back to <b className="font-semibold text-fg">{app.host}</b>. Only continue if you started this. You can disconnect it any time in Settings → API keys.
        </p>
        {!allowed && <FormNote>Only the owner or an admin of {workspace} can connect an app.</FormNote>}
        {allowed && locked && <p className="rounded-[12px] bg-surface-2 px-3.5 py-2.5 text-small font-medium">{locked} You can connect now, and the tools will work once you upgrade.</p>}
        {error && <FormNote>{error}</FormNote>}
        <div className="space-y-3">
          <button type="button" disabled={!!busy || !allowed} className={authButton} onClick={() => void answer(true)}>
            {busy === "yes" ? "Connecting…" : "Connect"}
          </button>
          <button type="button" disabled={!!busy} className={authGhost} onClick={() => void answer(false)}>
            Cancel
          </button>
        </div>
      </div>
    </AuthShell>
  );
}
