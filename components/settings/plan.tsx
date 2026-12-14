"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowSquareOut } from "@phosphor-icons/react";
import { useWorkspace } from "@/components/account/workspace";
import { BillingButton } from "@/components/account/checkout";
import type { Invoice } from "@/lib/server/billing";
import { featureName, PRO_PRICE, rulesFor, subscribed, type Feature } from "@/lib/server/entitlements";
import { btnPrimary, card, CardHead, Pill } from "./parts";

/** The workspace's plan: what's used this month (or what's left on Free), and the way up. */
export function PlanCard() {
  const ws = useWorkspace();
  if (!ws) return null;
  const rules = rulesFor(ws.plan);
  const manager = ws.role === "owner" || ws.role === "admin";
  // Without billing (a self-host) the included scans run on the install's own key, and there is no price.
  const key = ws.billing ? "HeatmapSEO's" : "this install's";
  const tip =
    ws.plan === "free"
      ? `Free includes 3 scans on ${key} DataForSEO key, grids up to 9×9. ${ws.billing ? `Pro is ${PRO_PRICE}:` : "Pro adds"} 300 scans a month, or unlimited on your own key.`
      : `300 scans a month on ${key} DataForSEO key, grids up to 9×9. Connect your own key for unlimited scans and grids up to 21×21, billed by DataForSEO at cost. Every tool, white label, up to 5 team members.`;
  const usage = ws.month ? Math.min(1, ws.month.used / Math.max(1, ws.month.included)) : 0;
  const line =
    ws.plan === "free"
      ? ws.scansLeft === 0
        ? "All 3 free scans are used."
        : `${ws.scansLeft} of 3 free scans left.`
      : ws.ownKey
        ? "Included scans go first, then your own DataForSEO key: unlimited."
        : ws.month
            ? "Connect your own DataForSEO key in Setup for unlimited scans."
            : "Everything is unlocked.";
  return (
    <section aria-label="Plan" className={`${card} p-5`}>
      <CardHead title="Plan" tip={tip} right={<Pill tone={ws.plan === "free" ? "plain" : "good"}>{rules.name}</Pill>} />
      {ws.month && (
        <div className="mt-4">
          <p className="flex justify-between gap-3 text-body font-medium">
            <span>
              <span className="tabular-nums">{ws.month.used}</span> of <span className="tabular-nums">{ws.month.included}</span> scans used this month
            </span>
            <span className="text-small text-fg-subtle">Resets {ws.month.resets}</span>
          </p>
          <span className="mt-2 block h-[6px] overflow-hidden rounded-full bg-line">
            <span className={`block h-full rounded-full ${usage >= 1 ? "bg-bad" : "bg-accent"}`} style={{ width: `${Math.max(2, usage * 100)}%` }} />
          </span>
        </div>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <p className="text-body font-medium">{line}</p>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {ws.plan === "free" && (
            <Link href="/upgrade" className={btnPrimary}>
              {ws.billing ? `Upgrade to Pro, ${PRO_PRICE}` : "See Pro"}
            </Link>
          )}
          {subscribed(ws.plan) && manager && ws.billing && (
            <BillingButton portal className={btnPrimary}>
              Manage billing
            </BillingButton>
          )}
        </div>
      </div>
    </section>
  );
}

/** What upgrading unlocks, in the locked card. */
const UNLOCK: Partial<Record<Feature, string>> = {
  team: `Upgrade to invite up to ${rulesFor("pro").seats} team members.`,
  branding: "Upgrade to unlock white label.",
  agents: "Upgrade to unlock agents (MCP).",
};

/** A settings tab the plan doesn't include. */
export function LockedCard({ feature }: { feature: Feature }) {
  const billing = useWorkspace()?.billing ?? true;
  return (
    <section aria-label={featureName(feature)} className={`${card} p-5`}>
      <CardHead title={featureName(feature)} tip={billing ? `Part of Pro: ${PRO_PRICE}.` : "Part of Pro."} right={<Pill tone="plain">Pro</Pill>} />
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <p className="text-body font-medium">{UNLOCK[feature] ?? `Upgrade to unlock ${featureName(feature).toLowerCase()}.`}</p>
        <Link href="/upgrade" className={`${btnPrimary} ml-auto`}>
          {billing ? `Upgrade to Pro for ${PRO_PRICE}` : "See Pro"}
        </Link>
      </div>
    </section>
  );
}

const invoiceDate = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });
const STATUS: Record<string, { label: string; tone: "good" | "warn" | "plain" }> = {
  paid: { label: "Paid", tone: "good" },
  open: { label: "Due", tone: "warn" },
  uncollectible: { label: "Unpaid", tone: "warn" },
  void: { label: "Void", tone: "plain" },
};

/** Past invoices from Stripe, each linking to Stripe's own page for it. */
export function InvoicesCard() {
  const [invoices, setInvoices] = useState<Invoice[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    fetch("/api/billing/invoices")
      .then(async (r) => {
        const j = (await r.json()) as { invoices?: Invoice[]; error?: string };
        if (!r.ok || !j.invoices) throw new Error(j.error ?? "Invoices couldn't be loaded.");
        if (alive) setInvoices(j.invoices);
      })
      .catch((e) => alive && setFailed(e instanceof Error ? e.message : "Invoices couldn't be loaded."));
    return () => {
      alive = false;
    };
  }, []);

  return (
    <section aria-label="Invoices" className={`${card} p-5`}>
      <CardHead title="Invoices" tip="Your invoices from Stripe. Open one to view or download it. Change your card or cancel with Manage billing." />
      {failed ? (
        <p className="mt-4 text-small text-bad">{failed}</p>
      ) : !invoices ? (
        <p className="mt-4 text-small text-fg-subtle">Loading…</p>
      ) : !invoices.length ? (
        <p className="mt-4 text-small text-fg-subtle">No invoices yet.</p>
      ) : (
        <ul className="mt-3 divide-y divide-border">
          {invoices.map((i) => {
            const st = STATUS[i.status ?? ""] ?? { label: i.status ?? "", tone: "plain" as const };
            return (
              <li key={i.id} className="flex items-center gap-3 py-2.5 text-small">
                <span className="w-[104px] shrink-0">{invoiceDate.format(new Date(i.date))}</span>
                <span className="min-w-0 flex-1 truncate font-mono text-fg-subtle max-sm:hidden">{i.number}</span>
                <span className="font-mono">{i.amountUsd.toLocaleString("en-US", { style: "currency", currency: i.currency.toUpperCase() })}</span>
                <Pill tone={st.tone}>{st.label}</Pill>
                {i.url ? (
                  <a href={i.url} target="_blank" rel="noreferrer" aria-label={`Open invoice ${i.number ?? ""}`} className="grid size-8 place-items-center rounded-full text-fg-subtle hover:bg-hover hover:text-fg">
                    <ArrowSquareOut className="size-4" />
                  </a>
                ) : (
                  <span className="size-8" />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
