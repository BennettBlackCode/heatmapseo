"use client";

import Link from "next/link";
import { useState } from "react";
import { authClient, authError, reloadTo } from "@/lib/auth/client";
import { authButton, authInput, authLink, AuthShell, Divider, Field, FormNote, GoogleButton, safeNext } from "./auth-ui";

const ERRORS: Record<string, string> = {
  google: "Google sign-in didn't finish. Try again.",
  INVALID_TOKEN: "That link has expired. Sign in to get a new one.",
  invalid_token: "That link has expired. Sign in to get a new one.",
  TOKEN_EXPIRED: "That link has expired. Sign in to get a new one.",
};

/** `count`: a first-time Google sign-in is a new account, so it's counted as a sign-up. */
export function SignInForm({ google, next, error, reset, count }: { google: boolean; next?: string; error?: string; reset?: boolean; count?: boolean }) {
  const to = safeNext(next);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok?: boolean; text: string } | null>(error ? { text: ERRORS[error] ?? "Sign-in didn't work. Try again." } : reset ? { ok: true, text: "Password changed. Sign in with the new one." } : null);

  return (
    <AuthShell
      title="Sign in"
      foot={
        <>
          New to HeatmapSEO?{" "}
          <Link href={`/sign-up${next ? `?next=${encodeURIComponent(to)}` : ""}`} className={authLink}>
            Create an account
          </Link>
        </>
      }
    >
      {google && (
        <>
          <GoogleButton next={to} count={count} onError={(text) => setNote({ text })} />
          <Divider />
        </>
      )}
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setNote(null);
          const { error: failed } = await authClient.signIn.email({ email, password, callbackURL: to });
          if (!failed) {
            reloadTo(to);
            return;
          }
          setBusy(false);
          if (failed.status === 403) setNote({ ok: true, text: "Confirm your email first. We just sent you a new link." });
          else if (failed.status === 401) setNote({ text: "That email and password don't match." });
          else setNote({ text: authError(failed) });
        }}
      >
        <Field label="Email">
          <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={authInput} />
        </Field>
        <Field label="Password">
          <input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={authInput} />
        </Field>
        <div className="flex justify-end">
          <Link href="/forgot-password" className={`text-small ${authLink}`}>
            Forgot password?
          </Link>
        </div>
        {note && <FormNote ok={note.ok}>{note.text}</FormNote>}
        <button type="submit" disabled={busy} className={authButton}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </AuthShell>
  );
}
