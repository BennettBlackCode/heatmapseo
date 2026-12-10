"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Check, MagnifyingGlass, Play, Plus, Star, Storefront, X } from "@phosphor-icons/react";
import { BusinessPicker } from "@/components/business-picker";
import { CostEstimate } from "./cost";
import { DemoBadge, focusRing, SegmentedControl } from "@/components/ui/controls";
import { FormSkeleton } from "@/components/ui/skeleton";
import { InfoTip } from "@/components/ui/tooltip";
import { useClientBusiness } from "@/lib/clients/store";
import { competitorsFromScans, type ScanCompetitors } from "@/lib/gbp-audit/competitors";
import { useProvider } from "@/lib/geogrid/hooks";
import { findNearby, startRun, useRuns } from "@/lib/reviews/client";
import { refOf, type BusinessRef } from "@/tools/gbp-audit/types";
import { fmtUsd } from "@/tools/geogrid/grid";
import type { Business } from "@/tools/geogrid/types";
import { estimateLines, nearbyUsd } from "@/tools/reviews/cost";
import { againOf } from "@/tools/reviews/run";
import { DEFAULT_COMPETITORS, DEFAULT_DEPTH, DEPTHS, isRunLike, MAX_COMPETITORS, type Priority, type ReviewRun, type ReviewsInput, type RunSummary } from "@/tools/reviews/types";
import { btnGhost, btnPrimary, card, Crumb } from "./parts";

const label = "text-small font-semibold text-fg";
const keyOf = (r: BusinessRef) => r.placeId || (r.cid ? `cid:${r.cid}` : r.name.toLowerCase());

type Candidate = BusinessRef & { from: "scan" | "nearby" | "given" };

/** The run `from` points at, for "Run again with changes". undefined while loading. */
function useSource(id?: string): ReviewRun | null | undefined {
  const [state, setState] = useState<{ id: string; run: ReviewRun | null } | null>(null);
  useEffect(() => {
    if (!id) return;
    let alive = true;
    fetch(`/api/reviews/runs/${encodeURIComponent(id)}`)
      .then(async (r) => (r.ok ? ((await r.json()) as { run?: unknown }).run : null))
      .then((run) => alive && setState({ id, run: isRunLike(run) ? run : null }))
      .catch(() => alive && setState({ id, run: null }));
    return () => {
      alive = false;
    };
  }, [id]);
  if (!id) return null;
  return state?.id === id ? state.run : undefined;
}

/**
 * `from` is a run id: "Run again" from a result starts with that comparison.
 * `business` is a client id: "Reviews" from a client's page starts with that business.
 */
export function ReviewsSetup({ from, business }: { from?: string; business?: string }) {
  const source = useSource(from);
  const client = useClientBusiness(business);
  const { runs } = useRuns();
  if (source === undefined || client === undefined) return <FormSkeleton width={620} center />;
  return <SetupForm initial={source ? againOf(source) : null} start={client} recent={runBusinesses(runs)} />;
}

function runBusinesses(runs: RunSummary[]): Business[] {
  const seen = new Map<string, Business>();
  for (const r of runs) if (!seen.has(r.business.id)) seen.set(r.business.id, r.business);
  return [...seen.values()];
}

function SetupForm({ initial, start, recent }: { initial: ReviewsInput | null; start: Business | null; recent: Business[] }) {
  const router = useRouter();
  const provider = useProvider();
  const demo = provider === "mock";
  const [business, setBusiness] = useState<Business | null>(start ?? initial?.business ?? null);
  const [candidates, setCandidates] = useState<Candidate[]>(() => initial?.competitors.map((c) => ({ ...c, from: "given" as const })) ?? []);
  const [picked, setPicked] = useState<string[]>(() => initial?.competitors.map(keyOf) ?? []);
  const [scan, setScan] = useState<{ businessId: string; found: ScanCompetitors | null } | null>(null);
  const [depth, setDepth] = useState<number>(initial?.depth ?? DEFAULT_DEPTH);
  const [priority, setPriority] = useState<Priority>(initial?.priority ?? "fast");
  const [adding, setAdding] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Competitors from the business's latest geo-grid scan: the listings it actually has to beat, and free to read.
  useEffect(() => {
    if (!business || initial) return;
    let alive = true;
    void competitorsFromScans(business).then((found) => {
      if (!alive) return;
      setScan({ businessId: business.id, found });
      if (found?.refs.length) {
        setCandidates((cur) => [...found.refs.map((r) => ({ ...r, from: "scan" as const })), ...cur.filter((c) => c.from !== "scan" && !found.refs.some((r) => keyOf(r) === keyOf(c)))]);
        setPicked((cur) => (cur.length ? cur : found.refs.slice(0, DEFAULT_COMPETITORS).map(keyOf)));
      }
    });
    return () => {
      alive = false;
    };
  }, [business, initial]);

  const chosen = useMemo(() => candidates.filter((c) => picked.includes(keyOf(c))), [candidates, picked]);
  const scanInfo = business && scan?.businessId === business.id ? scan.found : null;
  const allFromScan = chosen.length > 0 && chosen.every((c) => c.from === "scan");

  const reset = (b: Business | null) => {
    setBusiness(b);
    setCandidates([]);
    setPicked([]);
    setScan(null);
    setSearched(null);
    setError(null);
  };

  const toggle = (c: Candidate) => {
    const k = keyOf(c);
    setPicked((cur) => (cur.includes(k) ? cur.filter((x) => x !== k) : cur.length >= MAX_COMPETITORS ? cur : [...cur, k]));
  };

  const add = (refs: BusinessRef[], from: Candidate["from"], select: number) => {
    if (!business) return;
    const self = refOf(business);
    const fresh = refs.filter((r) => keyOf(r) !== keyOf(self) && r.name.toLowerCase() !== business.name.toLowerCase());
    setCandidates((cur) => [...cur, ...fresh.filter((r) => !cur.some((c) => keyOf(c) === keyOf(r))).map((r) => ({ ...r, from }))]);
    setPicked((cur) => {
      const next = [...cur];
      for (const r of fresh.slice(0, select)) if (next.length < MAX_COMPETITORS && !next.includes(keyOf(r))) next.push(keyOf(r));
      return next;
    });
  };

  const nearby = async () => {
    if (!business) return;
    setSearching(true);
    setError(null);
    try {
      const { competitors } = await findNearby(business);
      add(competitors, "nearby", Math.max(0, DEFAULT_COMPETITORS - picked.length));
      setSearched(business.id);
      if (!competitors.length) setError("No nearby listings in the same category. Add competitors by name.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "The search failed.");
    } finally {
      setSearching(false);
    }
  };

  const items = business ? [{ name: business.name, reviews: business.reviews }, ...chosen.map((c) => ({ name: c.name, reviews: c.reviews }))] : [];
  const lines = estimateLines({ depth, priority, items });

  const run = async () => {
    if (!business || !chosen.length) return;
    setRunning(true);
    setError(null);
    try {
      const competitors = chosen.map(({ from: _from, ...r }) => r); // eslint-disable-line @typescript-eslint/no-unused-vars
      const created = await startRun({ business, competitors, depth, priority, competitorSource: initial?.competitorSource ?? (allFromScan ? "scan" : chosen.every((c) => c.from === "nearby") ? "nearby" : "given"), sourceKeyword: initial?.sourceKeyword ?? (allFromScan ? scanInfo?.keyword : undefined) });
      router.push(`/tools/reviews/${created.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The run didn't start.");
      setRunning(false);
    }
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <Crumb page="New run" />
        {demo && <DemoBadge />}
      </div>

      <div className="mx-auto max-w-[620px]">
        <h1 className="mb-5 text-[30px] font-medium tracking-[-.03em] md:text-display">Review velocity</h1>

        <section aria-label="Run setup" className={card}>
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
                  <button type="button" disabled={running} onClick={() => reset(null)} className={`shrink-0 rounded-full px-2.5 py-1 text-caption font-medium text-fg-muted hover:bg-hover hover:text-fg disabled:opacity-40 ${focusRing}`}>
                    Change
                  </button>
                </div>
              ) : (
                <BusinessPicker demo={demo} recent={recent} onPick={reset} />
              )}
            </div>

            {business && (
              <div>
                <div className="flex items-center justify-between gap-3">
                  <h2 className={`${label} flex items-center gap-0.5`}>
                    Competitors
                    <InfoTip label="competitors" width={268}>
                      Up to {MAX_COMPETITORS}. When the business has a geo-grid scan, the listings that outrank it there are suggested first. Otherwise find the most-reviewed listings in its category nearby, or add competitors by name.
                    </InfoTip>
                  </h2>
                  <span className="font-mono text-caption font-semibold">
                    {chosen.length}/{MAX_COMPETITORS}
                  </span>
                </div>
                {scanInfo && <div className="mt-1.5 text-caption font-medium">From the scan for “{scanInfo.keyword}”</div>}

                {candidates.length > 0 && (
                  <ul className="mt-2.5 grid gap-1">
                    {candidates.map((c) => {
                      const on = picked.includes(keyOf(c));
                      const full = !on && picked.length >= MAX_COMPETITORS;
                      return (
                        <li key={keyOf(c)}>
                          <button type="button" onClick={() => toggle(c)} disabled={full || running} aria-pressed={on} className={`flex w-full items-center gap-3 rounded-inset px-3 py-2.5 text-left transition-colors disabled:opacity-40 ${on ? "bg-accent-soft" : "bg-surface-2 hover:bg-hover"} ${focusRing}`}>
                            <span className={`grid size-5 shrink-0 place-items-center rounded-md border ${on ? "border-accent bg-accent text-accent-fg" : "border-border-strong bg-surface"}`}>{on && <Check weight="bold" className="size-3" />}</span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-small font-semibold">{c.name}</span>
                              {c.address && <span className="block truncate text-caption text-fg-muted">{c.address}</span>}
                            </span>
                            {c.rating != null && (
                              <span className="inline-flex shrink-0 items-center gap-1 font-mono text-caption font-medium">
                                <Star weight="fill" className="size-3 text-star" />
                                {c.rating.toFixed(1)}
                                {c.reviews != null && <span>({c.reviews.toLocaleString("en-US")})</span>}
                              </span>
                            )}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}

                {adding ? (
                  <div className="mt-3 rounded-inset border border-border p-3">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-small font-semibold">Add a competitor</span>
                      <button type="button" aria-label="Close" onClick={() => setAdding(false)} className={`grid size-7 place-items-center rounded-full hover:bg-hover ${focusRing}`}>
                        <X weight="bold" className="size-3.5" />
                      </button>
                    </div>
                    <BusinessPicker
                      demo={demo}
                      clients={false}
                      onPick={(b) => {
                        add([{ ...refOf(b), rating: b.rating, reviews: b.reviews }], "given", 1);
                        setAdding(false);
                      }}
                    />
                  </div>
                ) : (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {searched !== business.id && (
                      <button type="button" onClick={() => void nearby()} disabled={searching || running} className={`${btnGhost} disabled:opacity-40`}>
                        <MagnifyingGlass weight="bold" className="size-4" /> {searching ? "Searching…" : "Find nearby"}
                        {!demo && <span className="font-mono text-caption">{fmtUsd(nearbyUsd(!business.category))}</span>}
                      </button>
                    )}
                    <button type="button" onClick={() => setAdding(true)} disabled={running || picked.length >= MAX_COMPETITORS} className={`${btnGhost} disabled:opacity-40`}>
                      <Plus weight="bold" className="size-4" /> Add by name
                    </button>
                  </div>
                )}
              </div>
            )}

            <div className="grid gap-5 sm:grid-cols-2">
              <div>
                <h2 className={`${label} mb-2.5 flex items-center gap-0.5`}>
                  Reviews per business
                  <InfoTip label="reviews per business" width={268}>
                    How many of each business&apos;s newest reviews to read. 100 covers about 3 months for a business getting 30 a month. Billed per 10 reviews, so a listing with fewer costs less.
                  </InfoTip>
                </h2>
                <SegmentedControl size="sm" className="w-full" label="Reviews per business" value={String(depth)} onChange={(v) => setDepth(+v)} options={DEPTHS.map((d) => ({ value: String(d), label: String(d) }))} />
              </div>
              <div>
                <h2 className={`${label} mb-2.5 flex items-center gap-0.5`}>
                  Speed
                  <InfoTip label="speed" width={268}>
                    Fast uses DataForSEO&apos;s priority queue and usually finishes in about a minute. Standard costs half and can take up to 45 minutes; you can leave the page while it runs.
                  </InfoTip>
                </h2>
                <SegmentedControl size="sm" className="w-full" label="Speed" value={priority} onChange={setPriority} options={[{ value: "fast", label: "Fast" }, { value: "standard", label: "Standard" }]} />
              </div>
            </div>
          </div>

          <footer className="border-t border-border px-5 pt-3 pb-3.5">
            <div className="flex items-center justify-between gap-4">
              <CostEstimate lines={lines} demo={demo} />
              <button type="button" onClick={() => void run()} disabled={!business || !chosen.length || running || !provider} className={`${btnPrimary} h-11 px-5 text-nav disabled:cursor-not-allowed disabled:opacity-40`}>
                <Play weight="fill" className="size-4" /> {running ? "Starting…" : "Run"}
              </button>
            </div>
            <p className="mt-1 text-caption leading-[1.45] font-medium empty:hidden" aria-live="polite">
              {error ?? (!business ? "Pick a business to start." : !chosen.length ? "Pick at least one competitor." : null)}
            </p>
          </footer>
        </section>
      </div>
    </>
  );
}
