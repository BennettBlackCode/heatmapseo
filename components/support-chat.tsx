"use client";

import { useEffect } from "react";

/**
 * The support chat: a Chatwoot website inbox (CHATWOOT_URL, CHATWOOT_WEBSITE_TOKEN, CHATWOOT_HMAC_TOKEN), as a
 * bubble in the bottom-right corner. Loads once per page load, only for a signed-in user, and only when
 * /api/support says it's set up. Without those settings it never loads.
 */

type Identity = { enabled: true; baseUrl: string; websiteToken: string; identifier: string; identifierHash: string; email: string; name?: string; attributes: Record<string, string> };

declare global {
  interface Window {
    chatwootSettings?: Record<string, unknown>;
    chatwootSDK?: { run: (options: { websiteToken: string; baseUrl: string }) => void };
    $chatwoot?: {
      setUser: (identifier: string, user: Record<string, unknown>) => void;
      setCustomAttributes: (attributes: Record<string, unknown>) => void;
      reset: () => void;
    };
  }
}

let started = false;

async function start() {
  if (started) return;
  started = true;
  const res = await fetch("/api/support", { cache: "no-store" }).catch(() => null);
  if (!res?.ok) return; // signed out
  const me = (await res.json()) as Identity | { enabled: false };
  if (!me.enabled) return; // not set up on this install
  window.chatwootSettings = { position: "right", type: "standard", darkMode: "auto", launcherTitle: "Chat with us" };
  window.addEventListener(
    "chatwoot:ready",
    () => {
      window.$chatwoot?.setUser(me.identifier, { email: me.email, name: me.name, identifier_hash: me.identifierHash });
      window.$chatwoot?.setCustomAttributes(me.attributes);
    },
    { once: true },
  );
  const script = document.createElement("script");
  script.id = "chatwoot-sdk";
  script.src = `${me.baseUrl}/packs/js/sdk.js`;
  script.async = true;
  script.onload = () => window.chatwootSDK?.run({ websiteToken: me.websiteToken, baseUrl: me.baseUrl });
  document.body.appendChild(script);
}

/** Starts the chat in the background (call once, from the app frame). */
export function useStartSupportChat() {
  useEffect(() => {
    // After the page has settled, so it never slows the first paint.
    const t = window.setTimeout(() => void start(), 1500);
    return () => window.clearTimeout(t);
  }, []);
}

/** On sign-out: forget this user's chat so the next person on this browser can't see it. */
export function resetSupportChat() {
  window.$chatwoot?.reset();
}
