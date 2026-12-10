"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { DownloadSimple, Play, Star, Storefront } from "@phosphor-icons/react";
import { BusinessPicker } from "@/components/business-picker";
import { CostEstimate } from "@/components/gbp-audit/cost";
import { btnPrimary, card } from "@/components/gbp-audit/report";
import { DemoBadge, focusRing, SegmentedControl } from "@/components/ui/controls";
import { FormSkeleton } from "@/components/ui/skeleton";
import { InfoTip } from "@/components/ui/tooltip";
import { fetchRun, lookupProfile, startRun, useCitationRuns } from "@/lib/citations/client";
import { useClientBusiness } from "@/lib/clients/store";
import { auditStore, useAudits } from "@/lib/gbp-audit/store";
import { estimateLines, USD } from "@/tools/citations/cost";
import { CORE_WEIGHT, directoriesFor, type Tier } from "@/tools/citations/directories";
import { phoneDigits } from "@/tools/citations/match";
import type { CitationSummary, Nap } from "@/tools/citations/types";
import type { Business } from "@/tools/geogrid/types";
import { Crumb } from "./run-view";

const label = "text-small font-semibold text-fg";
const input = "h-10 w-full rounded-[12px] border border-border-strong bg-surface px-3 text-small outline-none transition-colors placeholder:text-fg-subtle focus:border-fg disabled:opacity-60";

/**
 * `from` is a check id: "New check" from a result starts with that business and its details.
 * `business` is a client id: "New check" from a client's page starts with that business.
 */
export function CitationSetup({ from, business }: { from?: string; business?: string }) {
  const client = useClientBusiness(business);
  const { runs, provider, loaded } = useCitationRuns();
  if (client === undefined || !loaded) return <FormSkeleton width={600} center />;
  return <SetupForm from={from} start={client} runs={runs} demo={provider === "mock"} />;
}

/** Businesses checked before, newest first: listed in the picker under the clients. */
function checkedBusinesses(runs: CitationSummary[]): Business[] {
  const seen = new Map<string, Business>();
  for (const r of runs) if (!seen.has(r.business.id)) seen.set(r.business.id, r.business);
  return [...seen.values()];
}

const blankNap = (b: Business | null): Nap => ({ name: b?.name ?? "", address: b?.address ?? "", phone: "", website: "" });

function SetupForm({ from, start, runs, demo }: { from?: string; start: Business | null; runs: CitationSummary[]; demo: boolean }) {
  const router = useRouter();
  const { audits } = useAudits();
  const fromRun = from ? runs.find((r) => r.id === from) : undefined;
  const [business, setBusiness] = useState<Business | null>(start ?? fromRun?.business ?? null);
  const [nap, setNap] = useState<Nap>(blankNap(business));
  /** Where the details were filled from, once known; null while looking. */
  const [filled, setFilled] = useState<{ id: string; source: string | null } | null>(null);
  const [tier, setTier] = useState<Tier>("all");
  const [running, setRunning] = useState(false);
  const [looking, setLooking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Fill the details from what we already have, free: this business's last check, else its newest GBP audit.
  useEffect(() => {
    if (!business) return;
    let alive = true;
    void (async () => {
      const last = (from && runs.find((r) => r.id === from && r.business.id === business.id)) || runs.find((r) => r.business.id === business.id);
      const prev = last ? await fetchRun(last.id) : null;
      if (prev) return alive && (setNap(prev.nap), setFilled({ id: business.id, source: "last check" }));
      const audit = audits.find((a) => a.business.id === business.id);
      const full = audit ? await auditStore.get(audit.id) : undefined;
      if (!alive) return;
      if (full) {
        setNap({ name: business.name, address: full.subject.address ?? business.address, phone: full.subject.phone ?? "", website: full.subject.website ?? "" });
        setFilled({ id: business.id, source: "GBP audit" });
      } else {
        setNap(blankNap(business));
        setFilled({ id: business.id, source: null });
      }
    })();
    return () => {
      alive = false;
    };
    // Only when the business changes: later edits are the user's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [business]);

  const dirs = useMemo(() => directoriesFor(business?.category, "all"), [business?.category]);
  const core = dirs.filter((d) => d.weight >= CORE_WEIGHT).length;
  const lookup = !nap.phone.trim() && !nap.website.trim();
  const lines = estimateLines({ category: business?.category, tier, lookup });
  const ready = filled?.id === business?.id;
  const phoneBad = !!nap.phone.trim() && !phoneDigits(nap.phone);

  const set = (k: keyof Nap) => (e: React.ChangeEvent<HTMLInputElement>) => setNap((n) => ({ ...n, [k]: e.target.value }));

  const fill = async () => {
    if (!business) return;
    setLooking(true);
    setError(null);
    try {
      const p = await lookupProfile(business);
      setNap((n) => ({ ...n, phone: p.phone || n.phone, website: p.website || n.website, address: n.address || p.address }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "The lookup didn't work.");
    } finally {
      setLooking(false);
    }
  };

  const run = async () => {
    if (!business) return;
    setRunning(true);
    setError(null);
    try {
      const r = await startRun({ business, nap, tier });
      router.push(`/tools/citations/${r.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The check didn't start.");
      setRunning(false);
    }
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <Crumb page="New check" />
        {demo && <DemoBadge />}
      </div>

      <div className="mx-auto max-w-[600px]">
        <h1 className="mb-5 text-[30px] font-medium tracking-[-.03em] md:text-display">New check</h1>

        <section aria-label="Check setup" className={card}>
          <div className="space-y-7 p-5">
            {/* 1 · Business */}
            <div>
              <h2 className={`${label} mb-2.5`}>Business</h2>
              {business ? (
                <div className="flex items-center gap-3 rounded-inset bg-surface-2 p-3">
                  <span className="grid size-10 shrink-0 place-items-center rounded-full bg-inverse text-inverse-fg">
                    <Storefront weight="fill" className="size-[18px]" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-small font-semibold">{business.name}</div>
                    <div className="truncate text-caption">{business.category ?? business.address}</div>
                    {business.rating != null && (
                      <div className="mt-1 inline-flex items-center gap-1 font-mono text-caption">
                        <Star weight="fill" className="size-3 text-star" />
                        {business.rating.toFixed(1)}
                        {business.reviews != null && ` (${business.reviews.toLocaleString("en-US")})`}
                      </div>
                    )}
                  </div>
                  <button type="button" disabled={running} onClick={() => setBusiness(null)} className={`shrink-0 rounded-full px-2.5 py-1 text-caption font-medium hover:bg-hover disabled:opacity-40 ${focusRing}`}>
                    Change
                  </button>
                </div>
              ) : (
                <BusinessPicker demo={demo} recent={checkedBusinesses(runs)} onPick={setBusiness} />
              )}
            </div>

            {/* 2 · The details listings are checked against */}
            {business && (
              <div>
                <div className="mb-2.5 flex items-center justify-between gap-3">
                  <h2 className={`${label} flex items-center gap-0.5`}>
                    Check against
                    <InfoTip label="the details to check against" width={272}>
                      Every listing is compared with these. Start from the Google profile, then fix anything that has changed: an old phone number or a past address still showing on directories is exactly what this finds.
                      {ready && filled?.source ? ` Filled from the ${filled.source}.` : ""}
                    </InfoTip>
                  </h2>
                  {!demo && ready && (
                    <span className="inline-flex items-center gap-0.5">
                      <button type="button" onClick={() => void fill()} disabled={looking || running} className={`inline-flex h-8 items-center gap-1.5 rounded-full border border-border-strong px-3 text-caption font-medium hover:bg-hover disabled:opacity-50 ${focusRing}`}>
                        <DownloadSimple weight="bold" className="size-3.5" /> {looking ? "Looking up…" : "From Google"}
                      </button>
                      <InfoTip label="filling from Google">Reads the phone, website and address on the Google profile. One lookup, about ${USD.profile.toFixed(4)}.</InfoTip>
                    </span>
                  )}
                </div>
                {ready ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="grid gap-1.5 sm:col-span-2">
                      <span className="text-caption font-semibold">Name</span>
                      <input className={input} value={nap.name} onChange={set("name")} disabled={running} autoComplete="off" />
                    </label>
                    <label className="grid gap-1.5 sm:col-span-2">
                      <span className="text-caption font-semibold">Address</span>
                      <input className={input} value={nap.address} onChange={set("address")} disabled={running} autoComplete="off" />
                    </label>
                    <label className="grid gap-1.5">
                      <span className="text-caption font-semibold">Phone</span>
                      <input className={`${input} font-mono ${phoneBad ? "border-bad" : ""}`} value={nap.phone} onChange={set("phone")} disabled={running} placeholder="(512) 555-0100" inputMode="tel" autoComplete="off" />
                    </label>
                    <label className="grid gap-1.5">
                      <span className="text-caption font-semibold">Website</span>
                      <input className={input} value={nap.website} onChange={set("website")} disabled={running} placeholder="example.com" autoComplete="off" />
                    </label>
                  </div>
                ) : (
                  <div className="grid gap-3">
                    {[0, 1, 2].map((i) => (
                      <div key={i} className="sk h-10 rounded-[12px]" />
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* 3 · Directories */}
            {business && (
              <div className="flex items-center justify-between gap-3">
                <h2 className={`${label} flex items-center gap-0.5`}>
                  Directories
                  <InfoTip label="directories" width={280}>
                    {tier === "core" ? "The ones that matter most" : "Every directory that fits this kind of business"}: {directoriesFor(business.category, tier).map((d) => d.name).join(", ")}.
                  </InfoTip>
                </h2>
                <SegmentedControl
                  size="sm"
                  label="Directories"
                  value={tier}
                  onChange={setTier}
                  options={[
                    { value: "core", label: `Core ${core}` },
                    { value: "all", label: `All ${dirs.length}` },
                  ]}
                />
              </div>
            )}
          </div>

          <footer className="border-t border-border px-5 pt-3 pb-3.5">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
              <CostEstimate lines={lines} demo={demo} />
              <button type="button" onClick={() => void run()} disabled={!business || !ready || running || phoneBad || !nap.name.trim()} className={`${btnPrimary} h-11 px-5 text-nav disabled:cursor-not-allowed disabled:opacity-40 max-sm:w-full`}>
                <Play weight="fill" className="size-4" /> {running ? "Starting…" : "Run check"}
              </button>
            </div>
            <p className="mt-1 text-caption leading-[1.45] font-medium empty:hidden" aria-live="polite">
              {error ?? (!business ? "Pick a business to start." : phoneBad ? "The phone should be a 10-digit US number." : null)}
            </p>
          </footer>
        </section>
      </div>
    </>
  );
}
