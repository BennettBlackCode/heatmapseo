"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/**
 * Sends the browser to Stripe: checkout for Pro, or the billing portal (`portal`).
 */
export function BillingButton({ portal = false, confirm, className, children }: { portal?: boolean; confirm?: string; className: string; children: React.ReactNode }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    if (confirm && !window.confirm(confirm)) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(portal ? "/api/billing/portal" : "/api/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const body = (await res.json().catch(() => ({}))) as {
        url?: string;
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || (!body.url && !body.ok)) throw new Error(body.error ?? "That didn't work. Try again.");
      if (body.url) window.location.href = body.url;
      else {
        router.push("/settings/billing");
        router.refresh();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work. Try again.");
      setBusy(false);
    }
  };
  return (
    <>
      <button type="button" onClick={() => void go()} disabled={busy} className={`${className} disabled:opacity-60`}>
        {busy ? "Opening…" : children}
      </button>
      {error && (
        <p role="alert" className="basis-full text-small font-medium text-bad">
          {error}
        </p>
      )}
    </>
  );
}
