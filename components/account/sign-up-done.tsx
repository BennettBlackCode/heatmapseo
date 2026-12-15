"use client";

import { useEffect } from "react";
import { countSignUp, startAnalytics } from "@/lib/analytics";
import { AuthShell } from "./auth-ui";

let counted = false;

/** Counts a Google sign-up and moves on, within 2 seconds even if Google Analytics is blocked. */
export function SignUpDone({ id, to }: { id: string; to: string }) {
  useEffect(() => {
    // A full page load, so the app starts without the tag.
    const go = () => window.location.replace(new URL(to, window.location.origin).href);
    if (!counted) {
      counted = true;
      if (!startAnalytics(id, { returning: true, onBlocked: go })) return go();
      countSignUp("google", go);
    }
    const t = window.setTimeout(go, 2000);
    return () => window.clearTimeout(t);
  }, [id, to]);
  return (
    <AuthShell title="Your account is ready" lead="Taking you to your workspace.">
      <a href={to} className="text-small font-semibold text-fg-muted underline">
        Continue
      </a>
    </AuthShell>
  );
}
