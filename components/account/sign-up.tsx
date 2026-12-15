"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { countSignUp, startAnalytics, stopAnalytics } from "@/lib/analytics";
import { authClient, authError } from "@/lib/auth/client";
import { authButton, authInput, authLink, AuthShell, Divider, Field, FormNote, GoogleButton, safeNext } from "./auth-ui";

/**
 * `plans`: the hosted app, whose new accounts start on the Free plan. A self-host has no plans.
 * `analytics`: the Google Analytics ID new accounts are counted under. Off for invitations and when none is set.
 */
export function SignUpForm({ google, next, email: invited, plans = true, analytics }: { google: boolean; next?: string; email?: string; plans?: boolean; analytics?: string }) {
  const to = safeNext(next);
  const [name, setName] = useState("");
  const [email, setEmail] = useState(invited ?? "");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    if (!analytics) return;
    startAnalytics(analytics);
    return () => stopAnalytics(analytics);
  }, [analytics]);

  if (sent) {
    return (
      <AuthShell title="Check your email" lead={<>We sent a link to <b className="font-semibold text-fg">{email}</b>. Open it to finish setting up your account.</>}>
        <Link href={`/sign-in${next ? `?next=${encodeURIComponent(to)}` : ""}`} className={authButton}>
          Back to sign in
        </Link>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Create your account"
      lead={invited ? "Make an account to join your team." : plans ? "3 free scans to start. No card needed." : "Make an account to start tracking Google Maps rankings."}
      foot={
        <>
          Have an account?{" "}
          <Link href={`/sign-in${next ? `?next=${encodeURIComponent(to)}` : ""}`} className={authLink}>
            Sign in
          </Link>
        </>
      }
    >
      {google && (
        <>
          <GoogleButton next={to} count={!!analytics} onError={setError} />
          <Divider />
        </>
      )}
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (password.length < 8) return setError("Use at least 8 characters for the password.");
          setBusy(true);
          setError(null);
          const { error: failed } = await authClient.signUp.email({ name: name.trim() || email.split("@")[0], email, password, callbackURL: to });
          setBusy(false);
          if (failed) setError(failed.status === 422 ? "There's already an account with that email. Sign in instead." : authError(failed));
          else {
            setSent(true);
            if (analytics) countSignUp("email");
          }
        }}
      >
        <Field label="Name">
          <input required autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} className={authInput} />
        </Field>
        <Field label="Work email">
          <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={authInput} />
        </Field>
        <Field label="Password">
          <input type="password" required minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className={authInput} />
        </Field>
        {error && <FormNote>{error}</FormNote>}
        <button type="submit" disabled={busy} className={authButton}>
          {busy ? "Creating…" : "Create account"}
        </button>
      </form>
    </AuthShell>
  );
}
