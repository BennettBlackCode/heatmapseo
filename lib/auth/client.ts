"use client";

import { organizationClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

/** Better Auth from the browser: same origin, so cookies just work. */
export const authClient = createAuthClient({ plugins: [organizationClient()] });

/** The server's message for a failed call, in plain words. */
export function authError(e: { message?: string; status?: number } | null | undefined, fallback = "That didn't work. Try again.") {
  if (!e) return fallback;
  if (e.status === 429) return "Too many tries. Wait a minute and try again.";
  return e.message || fallback;
}

/** A full page load, so every layout re-reads the session after it changed (sign-in, sign-out, a new workspace). */
export function reloadTo(path: string) {
  window.location.href = new URL(path, window.location.origin).href;
}
