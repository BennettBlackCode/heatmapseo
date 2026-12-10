"use client";

import Link from "next/link";
import { useState } from "react";
import { authClient, authError, reloadTo } from "@/lib/auth/client";
import { authButton, authInput, authLink, AuthShell, Field, FormNote } from "./auth-ui";

export function ForgotForm() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok?: boolean; text: string } | null>(null);
  return (
    <AuthShell
      title="Reset your password"
      lead="We'll email you a link to choose a new one."
      foot={
        <Link href="/sign-in" className={authLink}>
          Back to sign in
        </Link>
      }
    >
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setNote(null);
          const { error } = await authClient.requestPasswordReset({ email, redirectTo: "/reset-password" });
          setBusy(false);
          // Same answer whether or not the account exists.
          setNote(error ? { text: authError(error) } : { ok: true, text: "If there's an account for that email, a reset link is on its way." });
        }}
      >
        <Field label="Email">
          <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={authInput} />
        </Field>
        {note && <FormNote ok={note.ok}>{note.text}</FormNote>}
        <button type="submit" disabled={busy} className={authButton}>
          {busy ? "Sending…" : "Send reset link"}
        </button>
      </form>
    </AuthShell>
  );
}

export function ResetForm({ token, error: linkError }: { token?: string; error?: string }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!token || linkError) {
    return (
      <AuthShell title="That link has expired" lead="Reset links work once, for an hour. Ask for a new one.">
        <Link href="/forgot-password" className={authButton}>
          Get a new link
        </Link>
      </AuthShell>
    );
  }
  return (
    <AuthShell title="Choose a new password">
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (password.length < 8) return setError("Use at least 8 characters.");
          setBusy(true);
          setError(null);
          const { error: failed } = await authClient.resetPassword({ newPassword: password, token });
          if (failed) {
            setBusy(false);
            setError(failed.status === 400 ? "That link has expired. Ask for a new one." : authError(failed));
          } else reloadTo("/sign-in?reset=1");
        }}
      >
        <Field label="New password">
          <input type="password" required minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className={authInput} />
        </Field>
        {error && <FormNote>{error}</FormNote>}
        <button type="submit" disabled={busy} className={authButton}>
          {busy ? "Saving…" : "Save password"}
        </button>
      </form>
    </AuthShell>
  );
}
