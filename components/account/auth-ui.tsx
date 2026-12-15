"use client";

import { LogoMark, logoTile } from "@/components/sidebar";
import Link from "next/link";
import { useState } from "react";
import { focusRing } from "@/components/ui/controls";

export const authInput = "h-11 w-full min-w-0 rounded-[12px] border border-border-strong bg-surface px-3.5 text-body outline-none transition-colors placeholder:text-fg-subtle focus:border-fg disabled:opacity-60";
export const authButton = `inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl btn-primary px-5 text-body font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${focusRing}`;
export const authGhost = `inline-flex h-11 w-full items-center justify-center gap-2.5 rounded-xl btn-outline px-5 text-body font-semibold disabled:opacity-50 ${focusRing}`;
export const authLink = `rounded font-semibold underline decoration-border-strong underline-offset-2 hover:decoration-fg ${focusRing}`;

/** The frame every sign-in screen shares: the mark, a title, one card. */
export function AuthShell({ title, lead, children, foot }: { title: string; lead?: React.ReactNode; children: React.ReactNode; foot?: React.ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-bg px-4 py-10">
      <div className="w-full max-w-[400px]">
        <Link href="/" className={`mx-auto mb-7 flex w-fit items-center gap-2.5 rounded-[10px] font-head ${focusRing}`}>
          <span className={`${logoTile} size-[38px]`}>
            <LogoMark />
          </span>
          <span className="text-title font-semibold">HeatmapSEO</span>
        </Link>
        <section className="rounded-card border border-border bg-surface p-7 shadow-card">
          <h1 className="text-[24px] leading-[1.2] font-semibold tracking-[-.02em]">{title}</h1>
          {lead && <p className="mt-2 text-body font-medium text-fg-muted">{lead}</p>}
          <div className="mt-6">{children}</div>
        </section>
        {foot && <p className="mt-5 text-center text-small font-medium text-fg-muted">{foot}</p>}
      </div>
    </main>
  );
}

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-small font-semibold">{label}</span>
      {children}
    </label>
  );
}

/** One line for what went wrong or what happened. */
export function FormNote({ ok, children }: { ok?: boolean; children: React.ReactNode }) {
  if (!children) return null;
  return (
    <p role={ok ? "status" : "alert"} className={`rounded-[12px] px-3.5 py-2.5 text-small font-medium ${ok ? "bg-good-soft text-good" : "bg-bad-soft text-bad"}`}>
      {children}
    </p>
  );
}

function GoogleLogo() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="size-[18px]">
      <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.2-2.1 3.5-5.1 3.5-8.7Z" />
      <path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24Z" />
      <path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8l4-3.1Z" />
      <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.9 3.6-4.9 6.7-4.9Z" />
    </svg>
  );
}

/** "Continue with Google". Only rendered when the server has Google keys. `count`: new accounts go by /sign-up/done, which counts them. */
export function GoogleButton({ next, count, onError }: { next: string; count?: boolean; onError: (message: string) => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      className={authGhost}
      onClick={async () => {
        setBusy(true);
        const { authClient, authError } = await import("@/lib/auth/client");
        const { error } = await authClient.signIn.social({ provider: "google", callbackURL: next, ...(count ? { newUserCallbackURL: `/sign-up/done?next=${encodeURIComponent(next)}` } : {}), errorCallbackURL: "/sign-in?error=google" });
        if (error) {
          onError(authError(error));
          setBusy(false);
        }
      }}
    >
      <GoogleLogo />
      Continue with Google
    </button>
  );
}

export function Divider() {
  return (
    <div className="my-5 flex items-center gap-3 text-small font-medium text-fg-muted">
      <span className="h-px flex-1 bg-border" />
      or
      <span className="h-px flex-1 bg-border" />
    </div>
  );
}

/** Where to go after signing in: a path on this site, never another site. */
export function safeNext(next: string | null | undefined, fallback = "/") {
  return next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : fallback;
}
