"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Play, Star, Storefront, X } from "@phosphor-icons/react";
import { BusinessPicker } from "@/components/business-picker";
import { CostLines } from "@/components/gbp-audit/cost";
import { btnPrimary, card } from "@/components/clients/parts";
import { DemoBadge, focusRing, SegmentedControl, Switch } from "@/components/ui/controls";
import { InfoTip } from "@/components/ui/tooltip";
import { useProvider } from "@/lib/geogrid/hooks";
import { runProspect, type RunStep } from "@/lib/prospects/client";
import { estimateLines } from "@/tools/gbp-audit/cost";
import type { AddonId, CostLine } from "@/tools/gbp-audit/types";
import { estimateCost, fmtUsd } from "@/tools/geogrid/grid";
import type { Business } from "@/tools/geogrid/types";
import { MAX_KEYWORDS } from "@/tools/prospects/types";
import { Crumb, prospectHref } from "./parts";

const label = "text-small font-semibold text-fg";
const SIZES = ["5", "7", "9"] as const;
const SPACINGS = ["0.5", "1", "2"] as const;
/** Review activity is the one add-on a sales report really uses; posts and Q&A stay off to keep it cheap. */
const AUDIT_ADDONS: AddonId[] = ["reviews"];
const COMPETITORS = 3;

const STEP_TEXT: Record<RunStep, string> = { scans: "Starting scans…", audit: "Auditing profile…", saving: "Saving…" };

function KeywordInput({ keywords, onChange, disabled }: { keywords: string[]; onChange: (k: string[]) => void; disabled: boolean }) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const k = draft.trim().toLowerCase();
    if (k && !keywords.includes(k) && keywords.length < MAX_KEYWORDS) onChange([...keywords, k]);
    setDraft("");
  };
  return (
    <div className="flex min-h-11 flex-wrap items-center gap-1.5 rounded-[12px] border border-border-strong bg-surface p-1.5 focus-within:border-fg">
      {keywords.map((k) => (
        <span key={k} className="inline-flex h-7 max-w-full items-center gap-1 rounded-full bg-chip pr-1 pl-2.5 text-small font-medium">
          <span className="truncate">{k}</span>
          <button type="button" disabled={disabled} aria-label={`Remove ${k}`} onClick={() => onChange(keywords.filter((x) => x !== k))} className={`grid size-5 place-items-center rounded-full hover:bg-hover ${focusRing}`}>
            <X weight="bold" className="size-3" />
          </button>
        </span>
      ))}
      {keywords.length < MAX_KEYWORDS && (
        <input
          value={draft}
          disabled={disabled}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === ",") {
              e.preventDefault();
              add();
            } else if (e.key === "Backspace" && !draft && keywords.length) onChange(keywords.slice(0, -1));
          }}
          onBlur={add}
          aria-label="Add a keyword"
          placeholder={keywords.length ? "Add another" : "plumber near me"}
          className="h-7 min-w-[120px] flex-1 bg-transparent px-1.5 text-small outline-none placeholder:text-fg-subtle"
        />
      )}
    </div>
  );
}

export function ProspectSetup() {
  const router = useRouter();
  const provider = useProvider();
  const demo = provider === "mock";
  const [business, setBusiness] = useState<Business | null>(null);
  const [keywords, setKeywords] = useState<string[]>([]);
  const [size, setSize] = useState<(typeof SIZES)[number]>("7");
  const [spacing, setSpacing] = useState<(typeof SPACINGS)[number]>("1");
  const [audit, setAudit] = useState(true);
  const [step, setStep] = useState<RunStep | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!step) return;
    const started = Date.now();
    const t = setInterval(() => setSeconds(Math.round((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(t);
  }, [step]);

  const pick = (b: Business) => {
    setBusiness(b);
    if (!keywords.length && b.category) setKeywords([b.category.toLowerCase()]);
  };

  const points = +size * +size;
  const scanCost = estimateCost(points, Math.max(1, keywords.length), 20, "queued");
  const lines: CostLine[] = [{ label: "Heatmap points", calls: scanCost.requests, usd: scanCost.usd }, ...(audit ? estimateLines({ competitorCount: COMPETITORS, addons: AUDIT_ADDONS }) : [])];
  const total = lines.reduce((s, l) => s + l.usd, 0);
  const running = step !== null;

  const run = async () => {
    if (!business || !keywords.length) return;
    setError(null);
    setSeconds(0);
    try {
      const { prospect } = await runProspect({ business, keywords, grid: { shape: "square", size: +size, spacing: +spacing, unit: "mi" }, audit: audit ? { addons: AUDIT_ADDONS, competitorCount: COMPETITORS } : null }, setStep);
      router.push(prospectHref(prospect.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : "The report couldn't be started.");
      setStep(null);
    }
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <Crumb page="New report" />
        {demo && <DemoBadge />}
      </div>

      <div className="mx-auto max-w-[600px]">
        <h1 className="mb-5 text-[30px] font-medium tracking-[-.03em] md:text-display">New report</h1>

        <section aria-label="Report setup" className={card}>
          <div className="space-y-7 p-5">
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
                <BusinessPicker demo={demo} clients={false} onPick={pick} />
              )}
            </div>

            <div>
              <h2 className={`${label} mb-2.5 flex items-center gap-0.5`}>
                Keywords
                <InfoTip label="keywords">Up to three searches a customer would type. Each one gets its own heatmap.</InfoTip>
              </h2>
              <KeywordInput keywords={keywords} onChange={setKeywords} disabled={running} />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <h2 className={`${label} mb-2.5 flex items-center gap-0.5`}>
                  Grid
                  <InfoTip label="the grid">Points searched from, in a square centred on the business. More points show more of the area and cost a little more.</InfoTip>
                </h2>
                <SegmentedControl label="Grid size" className="w-full" value={size} onChange={setSize} options={SIZES.map((s) => ({ value: s, label: `${s}×${s}` }))} />
              </div>
              <div>
                <h2 className={`${label} mb-2.5`}>Spacing</h2>
                <SegmentedControl label="Spacing between points" className="w-full" value={spacing} onChange={setSpacing} options={SPACINGS.map((s) => ({ value: s, label: `${s} mi` }))} />
              </div>
            </div>

            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-0.5 text-small font-semibold">
                Profile audit
                <InfoTip label="the profile audit" width={272}>
                  Scores the Google Business Profile against the {COMPETITORS} most-reviewed nearby listings in the same category, with review activity. Adds a GBP score and a profile fix to the report.
                </InfoTip>
              </div>
              <Switch label="Profile audit" checked={audit} disabled={running} onChange={setAudit} />
            </div>
          </div>

          <footer className="border-t border-border px-5 pt-3 pb-3.5">
            <div className="flex items-center justify-between gap-4">
              <div className="flex min-w-0 items-center gap-1.5">
                <span className="text-small font-medium whitespace-nowrap">Up to</span>
                <span className="text-stat leading-9 font-semibold tracking-[-.02em] whitespace-nowrap tabular-nums">{demo ? "$0.00" : fmtUsd(total)}</span>
                <InfoTip label="cost" width={264}>
                  {demo ? "Demo data is free. With a DataForSEO key this report would cost up to:" : "The most DataForSEO can charge. Scans run in the queued mode, the cheapest, and arrive within a few minutes. The monthly cap applies."}
                  <CostLines lines={lines} />
                </InfoTip>
              </div>
              <button type="button" onClick={() => void run()} disabled={!business || !keywords.length || running || !provider} className={`${btnPrimary} h-11 px-5 text-nav disabled:cursor-not-allowed disabled:opacity-40`}>
                <Play weight="fill" className="size-4" /> {step ? `${STEP_TEXT[step]}${step === "audit" ? ` ${seconds}s` : ""}` : "Run report"}
              </button>
            </div>
            <p className="mt-1 text-caption leading-[1.45] font-medium empty:hidden" aria-live="polite">
              {error ?? (!business ? "Pick a business to start." : !keywords.length ? "Add a keyword." : null)}
            </p>
          </footer>
        </section>
      </div>
    </>
  );
}
