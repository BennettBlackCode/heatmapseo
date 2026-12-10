"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Play, Star, Storefront } from "@phosphor-icons/react";
import { BusinessPicker } from "@/components/business-picker";
import { DemoBadge, focusRing, SegmentedControl, Switch } from "@/components/ui/controls";
import { InfoTip } from "@/components/ui/tooltip";
import { competitorsFromScans, type ScanCompetitors } from "@/lib/gbp-audit/competitors";
import { requestAudit } from "@/lib/gbp-audit/run";
import { useClientBusiness } from "@/lib/clients/store";
import { useAudit, useAudits } from "@/lib/gbp-audit/store";
import { useProvider } from "@/lib/geogrid/hooks";
import { estimateLines } from "@/tools/gbp-audit/cost";
import { ADDONS, DEFAULT_COMPETITORS, MAX_COMPETITORS, type AddonId, type Audit, type AuditSummary, type GbpAuditInput } from "@/tools/gbp-audit/types";
import type { Business } from "@/tools/geogrid/types";
import { Crumb } from "./audit-view";
import { CostEstimate } from "./cost";
import { btnPrimary, card } from "./report";
import { FormSkeleton } from "@/components/ui/skeleton";

const label = "text-small font-semibold text-fg";

const ADDON_ROWS: { id: AddonId; name: string; tip: string }[] = [
  { id: "reviews", name: "Review activity", tip: "Reads the 20 newest reviews of each business to work out new reviews per month and how many get an owner reply." },
  { id: "posts", name: "Posts", tip: "Reads each profile's newest updates to see when it last posted." },
  { id: "qa", name: "Questions", tip: "Reads the questions on each profile and counts how many have an answer." },
];

type Source = "scan" | "nearby";

/**
 * `from` is an audit id: "New audit" from a result starts with that business.
 * `business` is a client id: "New audit" from a client's page starts with that business.
 */
export function AuditSetup({ from, business }: { from?: string; business?: string }) {
  const source = useAudit(from ?? "");
  const client = useClientBusiness(business);
  const { audits } = useAudits();
  if ((from && source === undefined) || client === undefined) return <FormSkeleton width={600} center />;
  return <SetupForm initial={source ?? null} start={client} recent={auditedBusinesses(audits)} />;
}

/** Businesses audited before, newest first: listed in the picker under the clients. */
function auditedBusinesses(audits: AuditSummary[]): Business[] {
  const seen = new Map<string, Business>();
  for (const a of audits) if (!a.id.startsWith("demo-") && !seen.has(a.business.id)) seen.set(a.business.id, a.business);
  return [...seen.values()];
}

function SetupForm({ initial, start, recent }: { initial: Audit | null; start: Business | null; recent: Business[] }) {
  const router = useRouter();
  const provider = useProvider();
  const demo = provider === "mock";
  const [business, setBusiness] = useState<Business | null>(start ?? initial?.business ?? null);
  const [count, setCount] = useState(initial?.competitors.length || DEFAULT_COMPETITORS);
  const [addons, setAddons] = useState<AddonId[]>(initial?.addons ?? ADDONS);
  const [fromScan, setFromScan] = useState<{ businessId: string; found: ScanCompetitors | null } | null>(null);
  const [source, setSource] = useState<Source>("scan");
  const [running, setRunning] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);

  // Competitors the business's latest geo-grid scan already found: better than a search, and free.
  useEffect(() => {
    if (!business) return;
    let alive = true;
    void competitorsFromScans(business).then((found) => alive && setFromScan({ businessId: business.id, found }));
    return () => {
      alive = false;
    };
  }, [business]);

  useEffect(() => {
    if (!running) return;
    const started = Date.now();
    const t = setInterval(() => setSeconds(Math.round((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(t);
  }, [running]);

  const scan = business && fromScan?.businessId === business.id ? fromScan.found : null;
  const useScan = !!scan && source === "scan";
  const competitors = useScan ? scan.refs.slice(0, count) : undefined;
  const input: GbpAuditInput | null = business ? { business, competitors, competitorSource: useScan ? "scan" : undefined, sourceKeyword: useScan ? scan.keyword : undefined, competitorCount: count, addons } : null;
  const lines = estimateLines({ competitors, competitorCount: count, addons });

  const run = async () => {
    if (!input || !provider) return;
    setRunning(true);
    setSeconds(0);
    setError(null);
    try {
      const audit = await requestAudit(input);
      router.push(`/tools/gbp-audit/${audit.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The audit didn't finish.");
      setRunning(false);
    }
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <Crumb page="New audit" />
        {demo && <DemoBadge />}
      </div>

      <div className="mx-auto max-w-[600px]">
        <h1 className="mb-5 text-[30px] font-medium tracking-[-.03em] md:text-display">New audit</h1>

        <section aria-label="Audit setup" className={card}>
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
                    <div className="truncate text-caption text-fg-muted">{business.address}</div>
                    {business.rating != null && (
                      <div className="mt-1 inline-flex items-center gap-1 font-mono text-caption text-fg-muted">
                        <Star weight="fill" className="size-3 text-star" />
                        {business.rating.toFixed(1)}
                        {business.reviews != null && ` (${business.reviews.toLocaleString("en-US")})`}
                      </div>
                    )}
                  </div>
                  <button type="button" disabled={running} onClick={() => setBusiness(null)} className={`shrink-0 rounded-full px-2.5 py-1 text-caption font-medium text-fg-muted hover:bg-hover hover:text-fg disabled:opacity-40 ${focusRing}`}>
                    Change
                  </button>
                </div>
              ) : (
                <BusinessPicker demo={demo} recent={recent} onPick={setBusiness} />
              )}
            </div>

            {/* 2 · Competitors */}
            <div>
              <div className="flex items-center justify-between gap-3">
                <h2 className={`${label} flex items-center gap-0.5`}>
                  Competitors
                  <InfoTip label="competitors" width={264}>
                    The profiles this one is measured against. If the business has a geo-grid scan, its best-ranking competitors are used: the listings it actually has to beat. Otherwise the audit looks up the most-reviewed listings in the same category nearby.
                  </InfoTip>
                </h2>
                <SegmentedControl size="sm" label="Number of competitors" value={String(count)} onChange={(v) => setCount(+v)} options={Array.from({ length: MAX_COMPETITORS }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))} />
              </div>
              {scan && (
                <div className="mt-3 rounded-inset bg-surface-2 p-3">
                  <SegmentedControl size="sm" className="w-full" label="Where competitors come from" value={source} onChange={setSource} options={[{ value: "scan", label: `Scan · ${scan.keyword}` }, { value: "nearby", label: "Nearby search" }]} />
                  {useScan && (
                    <ol className="mt-2.5 space-y-1">
                      {scan.refs.slice(0, count).map((c, i) => (
                        <li key={`${c.name}-${i}`} className="flex items-center gap-2 text-small font-medium">
                          <span className="w-4 font-mono text-caption">{i + 1}</span>
                          <span className="truncate">{c.name}</span>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              )}
            </div>

            {/* 3 · Extras */}
            <div className="space-y-3.5">
              <h2 className={label}>Include</h2>
              {ADDON_ROWS.map((a) => (
                <div key={a.id} className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-0.5 text-small font-medium">
                    {a.name}
                    <InfoTip label={a.name}>{a.tip}</InfoTip>
                  </div>
                  <Switch label={a.name} checked={addons.includes(a.id)} onChange={(on) => setAddons((cur) => ADDONS.filter((x) => (x === a.id ? on : cur.includes(x))))} />
                </div>
              ))}
            </div>
          </div>

          {/* ── Cost + run ── */}
          <footer className="border-t border-border px-5 pt-3 pb-3.5">
            <div className="flex items-center justify-between gap-4">
              <CostEstimate lines={lines} demo={demo} />
              <button type="button" onClick={() => void run()} disabled={!business || running || !provider} className={`${btnPrimary} h-11 px-5 text-nav disabled:cursor-not-allowed disabled:opacity-40`}>
                <Play weight="fill" className="size-4" /> {running ? `Auditing… ${seconds}s` : "Run audit"}
              </button>
            </div>
            <p className="mt-1 text-caption leading-[1.45] font-medium empty:hidden" aria-live="polite">
              {error ?? (!business ? "Pick a business to start." : null)}
            </p>
          </footer>
        </section>
      </div>
    </>
  );
}
