"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { DemoBadge, SegmentedControl } from "@/components/ui/controls";
import { invalidateConfig } from "@/lib/geogrid/config";
import { Agents } from "./agents";
import { BrandingCard } from "./branding";
import { DataForSeoCard, PlacesCard } from "./keys";
import { api, card, type SettingsStatus } from "./parts";
import { InvoicesCard, LockedCard, PlanCard } from "./plan";
import { AddonsCard, DomainCard } from "./portal-domain";
import { SpendCard } from "./spend";
import { Team } from "./team";
import { useWorkspace } from "@/components/account/workspace";
import { EmailsCard } from "@/components/settings/emails";
import { can, subscribed } from "@/lib/server/entitlements";
import { Loading, PanelSkeleton } from "@/components/ui/skeleton";

export type SettingsTab = "setup" | "api-keys" | "team" | "billing" | "whitelabel" | "emails";

const TABS: { value: SettingsTab; label: string; hosted?: true }[] = [
  { value: "setup", label: "Setup" },
  { value: "api-keys", label: "API keys" },
  { value: "team", label: "Team" },
  { value: "billing", label: "Billing", hosted: true },
  { value: "whitelabel", label: "Whitelabel" },
  { value: "emails", label: "Emails" },
];

/**
 * The Settings screens. Setup: the DataForSEO and Google Places keys and the spend cap.
 * API keys: HeatmapSEO keys for agents (MCP). Team. Billing: plan and invoices, only where billing is set up
 * (a self-host has no plans, and /settings/billing sends it here). Whitelabel: branding.
 */
export function Settings({ tab }: { tab: SettingsTab }) {
  const router = useRouter();
  const ws = useWorkspace();
  const plan = ws?.plan ?? "free";
  const ownKeys = can(plan, "own-keys");
  const manager = ws?.role === "owner" || ws?.role === "admin";
  const [status, setStatus] = useState<SettingsStatus | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  /** The DataForSEO balance, and which key source it was read with. */
  const [balance, setBalance] = useState<{ source: string; usd: number | null } | null>(null);

  useEffect(() => {
    let alive = true;
    api<SettingsStatus>("")
      .then((s) => alive && setStatus(s))
      .catch((e) => alive && setFailed(e instanceof Error ? e.message : "Settings couldn't be loaded."));
    return () => {
      alive = false;
    };
  }, []);

  // The balance is a free call, so it is read whenever there is a key to ask with.
  const source = status?.dataforseo.source ?? null;
  useEffect(() => {
    if (source !== "saved" || !manager) return;
    let alive = true;
    api<{ ok: boolean; balanceUsd?: number }>("/keys/dataforseo", "POST", {})
      .then((r) => alive && setBalance({ source, usd: r.ok ? (r.balanceUsd ?? null) : null }))
      .catch(() => alive && setBalance({ source, usd: null }));
    return () => {
      alive = false;
    };
  }, [source, manager]);

  const onStatus = (next: SettingsStatus) => {
    // Real or demo data may have just changed: every other screen should ask again.
    if (next.provider !== status?.provider) invalidateConfig();
    setStatus(next);
  };

  return (
    <div className="mx-auto max-w-[720px]">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-4">
        <h1 className="sr-only">Settings</h1>
        {status?.provider === "mock" && <DemoBadge />}
        <div className="scroll-quiet -mx-1 max-w-full overflow-x-auto px-1 max-sm:w-full">
          <SegmentedControl label="Settings section" options={ws?.plan === "selfhost" ? TABS.filter((t) => !t.hosted) : TABS} value={tab} onChange={(t) => router.push(t === "setup" ? "/settings" : `/settings/${t}`)} />
        </div>
      </div>

      <div className="mt-[22px] space-y-[18px]">
        {failed ? (
          <p role="alert" className={`${card} p-5 text-small font-medium`}>
            {failed}
          </p>
        ) : !status ? (
          <Loading className="space-y-[18px]">{[[168, 3], [236, 5], [132, 2]].map(([h, n]) => <PanelSkeleton key={h} height={h} lines={n} />)}</Loading>
        ) : tab === "emails" ? (
          <EmailsCard />
        ) : tab === "team" ? (
          <Team />
        ) : tab === "whitelabel" ? (
          !can(plan, "branding") ? (
            <LockedCard feature="branding" />
          ) : (
            <>
              <BrandingCard />
              <DomainCard />
            </>
          )
        ) : tab === "api-keys" ? (
          !can(plan, "agents") ? <LockedCard feature="agents" /> : <Agents status={status} onStatus={onStatus} />
        ) : tab === "billing" ? (
          <>
            <PlanCard />
            <AddonsCard />
            {manager && subscribed(plan) && ws?.billing && <InvoicesCard />}
          </>
        ) : (
          <>
            <DataForSeoCard status={status} onStatus={onStatus} onBalance={(usd) => setBalance({ source: source ?? "saved", usd })} />
            {ownKeys && <SpendCard key={String(status.spend.capUsd)} status={status} onStatus={onStatus} balance={source !== "saved" ? null : balance?.source === source ? balance.usd : undefined} />}
            {ownKeys && <PlacesCard status={status} onStatus={onStatus} />}
          </>
        )}
      </div>
    </div>
  );
}
