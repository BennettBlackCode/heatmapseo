"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { ArrowLeft, Crosshair, Minus, Play, Plus, Star, Storefront, X } from "@phosphor-icons/react";
import { DemoBadge, focusRing, SegmentedControl, Switch } from "@/components/ui/controls";
import { InfoTip, Tooltip } from "@/components/ui/tooltip";
import { useConfig, useMediaQuery, useScans } from "@/lib/geogrid/hooks";
import { startRun } from "@/lib/geogrid/runner";
import { rememberedSetup, runSettings, type SetupGrid } from "@/lib/geogrid/setup-defaults";
import { distanceKm, estimateRun, fmtNum, fmtUsd, GRID_SIZES, gridLabel, KM_PER_MI, latticePoints, PACK_DEPTH, USD_PER_SERP, USD_PER_SERP_QUEUED } from "@/tools/geogrid/grid";
import { suggestKeywords } from "@/tools/geogrid/providers/mock";
import { DEPTHS } from "@/tools/geogrid/providers/provider";
import type { PinDatum } from "@/tools/geogrid/scale";
import { defaultRule, ruleOf, runsPerMonth } from "@/tools/geogrid/schedule";
import type { Business, GridSpec, RepeatRule, Scan, ScanSource } from "@/tools/geogrid/types";
import { CenterSearch } from "./center-search";
import { GridMap } from "./grid-map";
import { RepeatPicker } from "./repeat-picker";
import { btnPrimary } from "./scan-view";
import { MapSkeleton } from "@/components/ui/skeleton";
import { BusinessPicker } from "@/components/business-picker";
import { useClientBusiness } from "@/lib/clients/store";
import { useWorkspace } from "@/components/account/workspace";
import { instantAllowed, scanUnits } from "@/lib/server/entitlements";

const MAX_KEYWORDS = 10;
const SPACING_STEPS = [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 5, 8, 10];
/** Before a business is picked the map just shows the country. */
const PLACEHOLDER: GridSpec = { shape: "square", size: 3, spacing: 900, unit: "km", center: { lat: 38.6, lng: -96.5 }, disabled: [] };

const label = "text-small font-semibold text-fg";
const stepBtn = `grid size-8 shrink-0 place-items-center rounded-full border border-border-strong text-fg-muted transition-colors hover:bg-hover hover:text-fg disabled:opacity-40 ${focusRing}`;

interface Initial {
  business: Business | null;
  keywords: string[];
  grid: SetupGrid;
  depth: number;
  repeat: RepeatRule | null;
  /** Also scan the 3-pack on Google Search. */
  pack: boolean;
}

/** Re-using an old scan's rule: keep how often, but never start in the past. */
function freshRule(r: RepeatRule | null): RepeatRule | null {
  if (!r) return null;
  const d = defaultRule();
  return r.start < d.start ? { ...r, start: d.start } : r;
}

const BLANK: Initial = { business: null, keywords: [], grid: { shape: "square", size: 9, spacing: 1, unit: "mi", center: null, disabled: [] }, depth: 20, repeat: null, pack: false };

function initialFrom(scan: Scan | undefined, scans: Scan[]): Initial {
  if (scan) return { business: scan.business, keywords: [scan.keyword], grid: { ...scan.grid }, ...runSettings(scan, scans), repeat: freshRule(ruleOf(scan.schedule, scan.createdAt)) };
  return BLANK;
}

/** A client's "New scan": its business, on the grid its newest scan used (keywords are left to pick). */
function initialForBusiness(business: Business, scans: Scan[]): Initial {
  return { ...BLANK, business, ...rememberedSetup(business, scans) };
}

/**
 * `from` is a scan id: "New scan" from a result pre-fills everything from that scan.
 * `business` is a client id: "New scan" from a client's page starts with that business.
 * `query` is a typed business name or Maps link (the Overview's first-scan field): the business search starts with it.
 */
export function Setup({ from, business, query }: { from?: string; business?: string; query?: string }) {
  const { scans, loaded } = useScans();
  const client = useClientBusiness(business);
  if ((from && !loaded) || (business && (client === undefined || !loaded))) return <MapSkeleton panel="side" />;
  return <SetupForm initial={client ? initialForBusiness(client, scans) : initialFrom(from ? scans.find((s) => s.id === from) : undefined, scans)} recent={scannedBusinesses(scans)} query={query} remember={(b) => rememberedSetup(b, scans)} />;
}

/** Businesses scanned before, newest first: listed in the picker under the clients. */
function scannedBusinesses(scans: Scan[]): Business[] {
  const seen = new Map<string, Business>();
  for (const s of scans) if (!s.id.startsWith("demo-") && !seen.has(s.business.id)) seen.set(s.business.id, s.business);
  return [...seen.values()];
}

function SetupForm({ initial, recent, query, remember }: { initial: Initial; recent: Business[]; query?: string; remember: (b: Business) => ReturnType<typeof rememberedSetup> }) {
  const router = useRouter();
  const config = useConfig();
  const provider = config?.provider ?? null;
  const canRepeat = !!config?.repeat;
  const ws = useWorkspace();
  /** Grid sizes the plan allows: Free and Pro up to 9×9, or 21×21 on Pro with its own key or on a self-host. */
  const sizes = useMemo(() => GRID_SIZES.filter((s) => s <= (ws?.maxGrid ?? GRID_SIZES[GRID_SIZES.length - 1])), [ws?.maxGrid]);
  const desktop = useMediaQuery("(min-width: 1024px)");
  const [business, setBusiness] = useState(initial.business);
  const [keywords, setKeywords] = useState(initial.keywords);
  const [draft, setDraft] = useState("");
  const [grid, setGrid] = useState(() => (initial.grid.size > (ws?.maxGrid ?? Infinity) ? { ...initial.grid, size: ws!.maxGrid, disabled: [] } : initial.grid));
  const [depth, setDepth] = useState(initial.depth);
  const [speed, setSpeed] = useState<"queued" | "live">("queued");
  const [pack, setPack] = useState(initial.pack);
  const sources: ScanSource[] = pack ? ["maps", "pack"] : ["maps"];
  /** Where the Centre box last put the grid, to name the place while the grid is still there. */
  const [centredOn, setCentredOn] = useState<{ label: string; full: string; lat: number; lng: number } | null>(null);
  /** Bumped when the grid jumps somewhere new, so the map frames it again. */
  const [fitNonce, setFitNonce] = useState(0);
  const [chosenRepeat, setRepeat] = useState<RepeatRule | null>(initial.repeat);
  const repeat = canRepeat ? chosenRepeat : null;
  const [starting, setStarting] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const kwInput = useRef<HTMLInputElement>(null);

  const spec: GridSpec | null = useMemo(() => (business ? { ...grid, center: grid.center ?? { lat: business.lat, lng: business.lng } } : null), [business, grid]);
  const lattice = useMemo(() => (spec ? latticePoints(spec) : []), [spec]);
  const off = useMemo(() => new Set(grid.disabled), [grid.disabled]);
  // Before a business is picked, still count the points so the cost responds to the grid controls.
  const count = spec ? lattice.filter((p) => !off.has(p.i)).length : latticePoints({ ...PLACEHOLDER, ...grid, center: PLACEHOLDER.center }).length;
  const offCount = spec ? lattice.length - count : 0;
  const pins = useMemo(() => {
    const dot: PinDatum = { kind: "dot", label: "", title: "Will be scanned. Click to switch off." };
    const none: PinDatum = { kind: "off", label: "", title: "Switched off. Click to scan this point." };
    return new Map(lattice.map((p) => [p.i, off.has(p.i) ? none : dot]));
  }, [lattice, off]);

  const moved = business && spec ? distanceKm(spec.center, business) : 0;
  // Instant costs about 3× Standard, so on real data it runs only on the workspace's own key (or a self-host's).
  const instantOk = provider !== "dataforseo" || (!!ws && instantAllowed(ws.plan, ws.ownKey));
  // Standard runs on the server (needs D1 with the schedule tables); otherwise this page runs it live.
  const mode = config?.queue && config?.storage === "d1" ? (instantOk ? speed : "queued") : "live";
  const cost = estimateRun(count, Math.max(1, keywords.length), depth, mode, sources);
  // Repeats are always queued on the server, at the lower price.
  const monthly = estimateRun(count, Math.max(1, keywords.length), depth, "queued", sources).usd * runsPerMonth(repeat);
  const demo = provider === "mock";
  const suggestions = business ? suggestKeywords(business).filter((k) => !keywords.includes(k)).slice(0, 4) : [];

  const patch = (g: Partial<typeof grid>) => setGrid((cur) => ({ ...cur, ...g }));
  /** A business scanned before starts on its last grid, with the same centre, points switched off and 3-pack choice. */
  const pickBusiness = (b: Business) => {
    setBusiness(b);
    setCentredOn(null);
    const last = remember(b);
    if (last) {
      setGrid(last.grid.size > (ws?.maxGrid ?? Infinity) ? { ...last.grid, size: ws!.maxGrid, disabled: [] } : last.grid);
      setDepth(last.depth);
      setPack(last.pack);
    } else patch({ center: null, disabled: [] });
    setTimeout(() => kwInput.current?.focus(), 50);
  };
  /** Changing the lattice makes old "switched off" indexes meaningless. */
  const reshape = (g: Partial<typeof grid>) => setGrid((cur) => ({ ...cur, ...g, disabled: [] }));
  const addKeywords = (raw: string) => {
    const next = raw.split(/[\n,]+/).map((k) => k.trim().toLowerCase()).filter(Boolean);
    if (next.length) setKeywords((cur) => [...new Set([...cur, ...next])].slice(0, MAX_KEYWORDS));
    setDraft("");
  };
  const stepSpacing = (dir: 1 | -1) => {
    const at = SPACING_STEPS.findIndex((s) => s >= grid.spacing - 1e-9);
    const exact = at !== -1 && Math.abs(SPACING_STEPS[at] - grid.spacing) < 1e-9;
    const next = dir === 1 ? (at === -1 ? SPACING_STEPS.length - 1 : exact ? at + 1 : at) : at === -1 ? SPACING_STEPS.length - 1 : at - 1;
    patch({ spacing: SPACING_STEPS[Math.max(0, Math.min(SPACING_STEPS.length - 1, next))] });
  };
  const sizeAt = sizes.indexOf(grid.size);
  const noFreeScans = ws?.scansLeft === 0 && provider === "dataforseo";
  // On a plan's included scans (our key) the run is counted in scans, not dollars.
  const month = provider === "dataforseo" ? (ws?.month ?? null) : null;
  const units = scanUnits(count) * Math.max(1, keywords.length) * sources.length;
  const monthLeft = month ? Math.max(0, month.included - month.used) : null;

  // Standard scans use the included scans while they last, then the workspace's own key.
  const onIncluded = monthLeft !== null && mode === "queued" && units <= monthLeft;
  const overMonth = monthLeft !== null && mode === "queued" && units > monthLeft && !ws?.ownKey;
  const problem = noFreeScans
    ? "You've used your 3 free scans. Upgrade to keep scanning."
    : overMonth
      ? `${monthLeft} of this month's scans left, and this needs ${units}. Connect your own DataForSEO key for unlimited. Resets ${month!.resets}.`
      : !business ? "Pick a business to start." : !keywords.length ? "Add at least one keyword." : count === 0 ? "Every point is switched off." : null;
  const run = async () => {
    if (!business || !spec || problem || !provider) return;
    setStarting(true);
    setRefused(null);
    // Real scans only: don't start one the monthly spend cap would stop half way. (The server enforces the cap either way.)
    if (provider === "dataforseo" && !onIncluded) {
      const budget = await fetch(`/api/settings/budget?need=${cost.usd}`)
        .then((r) => r.json() as Promise<{ ok?: boolean; error?: string }>)
        .catch(() => null);
      if (budget && budget.ok === false) {
        setRefused(budget.error ?? "The monthly spend cap is reached.");
        setStarting(false);
        return;
      }
    }
    try {
      const scans = await startRun({ business, keywords, grid: { ...spec, center: { lat: +spec.center.lat.toFixed(6), lng: +spec.center.lng.toFixed(6) }, disabled: spec.disabled.filter((i) => lattice.some((p) => p.i === i)) }, depth, provider, schedule: repeat ?? "once", mode, sources });
      router.push(`/tools/geogrid/${scans[0].id}`);
      // The layout's workspace (free scans left) was read before this scan: read it again.
      router.refresh();
    } catch (e) {
      setRefused(e instanceof Error ? e.message : "Couldn't start the scan.");
      setStarting(false);
    }
  };

  return (
    <div className="flex h-full flex-col-reverse lg:flex-row">
      {/* ── Panel ── */}
      <section aria-label="Scan setup" className="flex min-h-0 flex-1 flex-col border-border bg-surface max-lg:border-t lg:w-[408px] lg:flex-none lg:border-r">
        {/* On phones the top bar already says "New scan". */}
        <header className="flex items-center gap-3 border-b border-border px-5 py-3 max-nav:hidden">
          <Link href="/tools/geogrid" aria-label="Back to scans" title="Back to scans" className={`grid size-9 shrink-0 place-items-center rounded-full border border-border-strong hover:bg-hover ${focusRing}`}>
            <ArrowLeft weight="bold" className="size-4" />
          </Link>
          <h1 className="flex-1 text-title font-semibold">New scan</h1>
          {demo && <DemoBadge />}
        </header>

        <div className="scroll-quiet min-h-0 flex-1 space-y-7 overflow-y-auto px-5 py-5">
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
                  <div className="mt-1 flex items-center gap-2 text-caption">
                    {business.rating != null && (
                      <span className="inline-flex items-center gap-1 font-mono text-fg-muted">
                        <Star weight="fill" className="size-3 text-star" />
                        {business.rating.toFixed(1)}
                        {business.reviews != null && ` (${business.reviews})`}
                      </span>
                    )}
                    {business.openNow != null && (
                      <Tooltip focusable width={236} content={business.openNow ? "Open right now, so this scan shows the business at its best." : "Closed right now. Google shows closed businesses lower, so this scan will look worse than one run during opening hours."}>
                        <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-px font-medium ${business.openNow ? "bg-good-soft text-good" : "bg-warn-soft text-warn"}`}>
                          <i className="size-1.5 rounded-full bg-current" />
                          {business.openNow ? "Open now" : "Closed now"}
                        </span>
                      </Tooltip>
                    )}
                  </div>
                </div>
                <button type="button" onClick={() => { setBusiness(null); setCentredOn(null); patch({ center: null, disabled: [] }); }} className={`shrink-0 rounded-full px-2.5 py-1 text-caption font-medium text-fg-muted hover:bg-hover hover:text-fg ${focusRing}`}>
                  Change
                </button>
              </div>
            ) : (
              <BusinessPicker demo={demo} recent={recent} initialQuery={query} onPick={pickBusiness} />
            )}
          </div>

          {/* 2 · Keywords */}
          <div>
            <div className="mb-2.5 flex items-baseline justify-between">
              <h2 className={label}>Keywords</h2>
              <span className="font-mono text-caption">
                {keywords.length} / {MAX_KEYWORDS}
              </span>
            </div>
            <div className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-[12px] border border-border-strong bg-surface p-1.5 transition-colors focus-within:border-fg" onClick={() => kwInput.current?.focus()}>
              {keywords.map((k) => (
                <span key={k} className="inline-flex h-7 items-center gap-1 rounded-full bg-chip pr-1 pl-2.5 text-caption font-medium">
                  {k}
                  <button type="button" aria-label={`Remove ${k}`} onClick={() => setKeywords((cur) => cur.filter((x) => x !== k))} className={`grid size-5 place-items-center rounded-full hover:bg-border-strong ${focusRing}`}>
                    <X weight="bold" className="size-2.5" />
                  </button>
                </span>
              ))}
              <input
                ref={kwInput}
                value={draft}
                disabled={keywords.length >= MAX_KEYWORDS}
                onChange={(e) => (/[\n,]/.test(e.target.value) ? addKeywords(e.target.value) : setDraft(e.target.value))}
                onPaste={(e) => {
                  const text = e.clipboardData.getData("text");
                  if (/[\n,]/.test(text)) {
                    e.preventDefault();
                    addKeywords(text);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addKeywords(draft);
                  } else if (e.key === "Backspace" && !draft) setKeywords((cur) => cur.slice(0, -1));
                }}
                onBlur={() => draft.trim() && addKeywords(draft)}
                placeholder={keywords.length ? "Add another" : "e.g. plumber near me"}
                aria-label="Add a keyword"
                className="h-7 min-w-[120px] flex-1 bg-transparent px-1.5 text-small outline-none placeholder:text-fg-subtle"
              />
            </div>
            {suggestions.length > 0 && keywords.length < MAX_KEYWORDS && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {suggestions.map((k) => (
                  <button key={k} type="button" onClick={() => addKeywords(k)} className={`inline-flex h-7 items-center gap-1 rounded-full border border-dashed border-border-strong px-2.5 text-caption text-fg-muted transition-colors hover:border-solid hover:bg-hover hover:text-fg ${focusRing}`}>
                    <Plus weight="bold" className="size-2.5" /> {k}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* 3 · Grid */}
          <div>
            <div className="mb-2.5 flex items-center justify-between">
              <h2 className={`${label} flex items-center gap-0.5`}>
                Grid
                <InfoTip label="the grid">The scan checks the ranking from every point. A circle reaches as far as a square with about 20% fewer points. On the map, click a point to skip it and drag the center pin to move the grid. To center it on a town, type the town in Grid Center.</InfoTip>
              </h2>
              <SegmentedControl size="sm" label="Grid shape" value={grid.shape} onChange={(shape) => reshape({ shape })} options={[{ value: "square", label: "Square" }, { value: "circle", label: "Circle" }]} />
            </div>

            <div className="rounded-inset bg-surface-2 p-3.5">
              <div className="flex items-center gap-3">
                <span className="w-[58px] text-caption font-medium">Size</span>
                <button type="button" aria-label="Smaller grid" className={stepBtn} disabled={sizeAt <= 0} onClick={() => reshape({ size: sizes[sizeAt - 1] })}>
                  <Minus weight="bold" className="size-3" />
                </button>
                <input type="range" min={0} max={sizes.length - 1} step={1} value={sizeAt} onChange={(e) => reshape({ size: sizes[+e.target.value] })} aria-label="Grid size" aria-valuetext={gridLabel({ ...PLACEHOLDER, ...grid, center: PLACEHOLDER.center })} className="h-1 min-w-0 flex-1 cursor-pointer accent-fg" />
                <button type="button" aria-label="Larger grid" className={stepBtn} disabled={sizeAt >= sizes.length - 1} onClick={() => reshape({ size: sizes[sizeAt + 1] })}>
                  <Plus weight="bold" className="size-3" />
                </button>
                <span className="w-[58px] text-right font-mono text-small font-medium">{grid.shape === "circle" ? `⌀${grid.size}` : `${grid.size}×${grid.size}`}</span>
              </div>
              <div className="mt-3 flex items-center gap-3">
                <span className="w-[58px] text-caption font-medium">Spacing</span>
                <button type="button" aria-label="Less spacing" className={stepBtn} disabled={grid.spacing <= SPACING_STEPS[0]} onClick={() => stepSpacing(-1)}>
                  <Minus weight="bold" className="size-3" />
                </button>
                <input
                  type="number"
                  inputMode="decimal"
                  min={0.05}
                  max={50}
                  step={0.05}
                  value={grid.spacing}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (Number.isFinite(v) && v > 0) patch({ spacing: Math.min(50, v) });
                  }}
                  aria-label={`Spacing in ${grid.unit}`}
                  className="h-8 min-w-0 flex-1 rounded-[10px] border border-border-strong bg-surface text-center font-mono text-small outline-none focus:border-fg"
                />
                <button type="button" aria-label="More spacing" className={stepBtn} disabled={grid.spacing >= SPACING_STEPS[SPACING_STEPS.length - 1]} onClick={() => stepSpacing(1)}>
                  <Plus weight="bold" className="size-3" />
                </button>
                <SegmentedControl
                  size="sm"
                  className="w-[58px] shrink-0"
                  label="Distance unit"
                  value={grid.unit}
                  // Keep the grid the same size on the ground when switching units.
                  onChange={(unit) => unit !== grid.unit && patch({ unit, spacing: +(unit === "km" ? grid.spacing * KM_PER_MI : grid.spacing / KM_PER_MI).toFixed(2) })}
                  options={[{ value: "mi", label: "mi" }, { value: "km", label: "km" }]}
                />
              </div>
              {business && spec && (
                <div className="mt-3.5 border-t border-border pt-3">
                  <div className="mb-1.5 flex items-center gap-0.5 text-caption font-medium">
                    Grid Center
                    <InfoTip label="the grid center" width={288}>
                      Leave this blank and we&apos;ll center the grid on the business. To check a different area,{" "}
                      {config?.autocomplete ? "type a town, ZIP code or address, or paste coordinates or a Google Maps link." : "paste coordinates or a Google Maps link."} You can also drag the center pin on the map.
                    </InfoTip>
                  </div>
                  <CenterSearch
                    className="w-full"
                    near={spec.center}
                    places={!!config?.autocomplete}
                    onPick={({ center, label, full }) => {
                      patch({ center });
                      setCentredOn({ label, full, ...center });
                      setFitNonce((n) => n + 1);
                    }}
                  />
                </div>
              )}
            </div>

            <p className="mt-2.5 text-small font-medium">
              {count} points · {fmtNum(((grid.size - 1) / 2) * grid.spacing, 2)} {grid.unit} radius
            </p>
            {ws && grid.size === ws.maxGrid && grid.size < 21 && (
              <p className="mt-1 text-small font-medium text-fg-muted">
                {ws.plan === "free" ? (
                  <>
                    Pro scans up to 9×9.{" "}
                    <Link href="/upgrade" className="font-semibold text-accent-strong hover:underline">
                      Get Pro
                    </Link>
                  </>
                ) : (
                  <>
                    Bigger grids run on your own DataForSEO key.{" "}
                    <Link href="/settings" className="font-semibold text-accent-strong hover:underline">
                      Add your key
                    </Link>
                  </>
                )}
              </p>
            )}
            {business && (
              <div className="mt-2 space-y-1.5 text-caption">
                {offCount > 0 && (
                  <p className="flex items-center justify-between gap-2">
                    <span>
                      <span className="font-mono">{offCount}</span> point{offCount === 1 ? "" : "s"} off
                    </span>
                    <button type="button" onClick={() => patch({ disabled: [] })} className={`rounded font-medium text-fg underline decoration-border-strong underline-offset-2 hover:decoration-fg ${focusRing}`}>
                      Turn all on
                    </button>
                  </p>
                )}
                {moved > 0.03 && spec && (
                  <p className="flex items-center justify-between gap-2">
                    {centredOn && grid.center?.lat === centredOn.lat && grid.center?.lng === centredOn.lng ? (
                      <span className="min-w-0 truncate" title={centredOn.full}>
                        On <span className="font-medium">{centredOn.label}</span>, <span className="font-mono">{fmtNum(grid.unit === "mi" ? moved / KM_PER_MI : moved, 2)} {grid.unit}</span> from the business
                      </span>
                    ) : (
                      <span>
                        Moved <span className="font-mono">{fmtNum(grid.unit === "mi" ? moved / KM_PER_MI : moved, 2)} {grid.unit}</span>
                      </span>
                    )}
                    <button type="button" onClick={() => { patch({ center: null }); setCentredOn(null); }} className={`inline-flex shrink-0 items-center gap-1 rounded whitespace-nowrap font-medium text-fg underline decoration-border-strong underline-offset-2 hover:decoration-fg ${focusRing}`}>
                      <Crosshair weight="bold" className="size-3" /> Re-center
                    </button>
                  </p>
                )}
              </div>
            )}
          </div>

          {/* 4 · Results per point, speed, repeat */}
          <div className="space-y-3.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-0.5 text-small font-medium">
                Results per point
                <InfoTip label="results per point">How far down Google&apos;s list each point looks for the business. Anything past this counts as not found. Deeper scans cost more.</InfoTip>
              </div>
              <SegmentedControl size="sm" label="Results per point" value={String(depth)} onChange={(v) => setDepth(+v)} options={DEPTHS.map((d) => ({ value: String(d), label: String(d) }))} />
            </div>
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-0.5 text-small font-medium">
                Also check the 3-pack
                <InfoTip label="the 3-pack" width={296}>
                  The 3-pack is the map box on Google Search, above the regular results. Google ranks it a little differently from the Maps app, so a business can show up in one and not the other. This adds a second scan of the top {PACK_DEPTH} there for each keyword, so the run costs twice as much.
                </InfoTip>
              </div>
              <Switch checked={pack} onChange={setPack} label="Also check the Google Search 3-pack" />
            </div>
            {canRepeat && config?.storage === "d1" && instantOk && (
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-0.5 text-small font-medium">
                  Speed
                  <InfoTip label="speed" width={280}>
                    Standard runs on the server at ${USD_PER_SERP_QUEUED} a search. Results arrive in a few minutes and you can close the page. Instant runs from this page at ${USD_PER_SERP} a search and fills in live; keep the page open until it finishes.
                  </InfoTip>
                </div>
                <SegmentedControl size="sm" label="Speed" value={speed} onChange={setSpeed} options={[{ value: "queued", label: "Standard" }, { value: "live", label: "Instant" }]} />
              </div>
            )}
            <RepeatPicker value={repeat} onChange={setRepeat} available={canRepeat} />
          </div>
        </div>

        {/* ── Cost + run ── */}
        <footer className="border-t border-border bg-surface px-5 pt-3 pb-3.5">
          <div className="flex items-center justify-between gap-4">
            {onIncluded && month ? (
            <div className="flex min-w-0 items-center gap-2">
              <span className="text-stat leading-9 font-semibold tracking-[-.02em] whitespace-nowrap tabular-nums">
                {units} scan{units === 1 ? "" : "s"}
              </span>
              <span className="text-small font-medium whitespace-nowrap text-fg-muted">of {monthLeft} left</span>
              <InfoTip label="included scans">
                Runs on your plan&apos;s included scans, counted as 9×9 grids: a {grid.size}×{grid.size} grid counts as {scanUnits(count)}.{keywords.length > 1 ? ` × ${keywords.length} keywords.` : ""}{pack ? " The 3-pack doubles it." : ""} {repeat ? "Each repeat counts again. " : ""}They reset on {month.resets}.
              </InfoTip>
            </div>
            ) : (
            <div className="flex min-w-0 items-center gap-2">
              <span className="text-stat leading-9 font-semibold tracking-[-.02em] whitespace-nowrap tabular-nums">{fmtUsd(cost.usd)}</span>
              {repeat && <span className="text-small font-medium whitespace-nowrap">≈ {fmtUsd(monthly)} / mo</span>}
              {month && ws?.ownKey && <span className="text-small font-medium whitespace-nowrap text-fg-muted">on your key</span>}
              <InfoTip label="cost">
                {month && ws?.ownKey ? (mode === "live" ? "Instant scans run on your own DataForSEO key. " : `More than the ${monthLeft} included scans left this month, so this runs on your own DataForSEO key. `) : ""}
                {count} points × {Math.max(1, keywords.length)} keyword{keywords.length > 1 ? "s" : ""}{pack ? " × 2 (Google Maps and the 3-pack)" : ""} = {cost.requests.toLocaleString("en-US")} DataForSEO requests. An estimate; the real charge is recorded after the scan.
                {` At $${mode === "queued" ? USD_PER_SERP_QUEUED : USD_PER_SERP} a request.`}
                {repeat && ` Repeats run on the server at $${USD_PER_SERP_QUEUED}: about ${runsPerMonth(repeat).toFixed(1).replace(/\.0$/, "")} a month.`}
              </InfoTip>
            </div>
            )}
            <button type="button" onClick={run} disabled={!!problem || starting || !provider} className={`${btnPrimary} h-11 px-5 text-nav disabled:cursor-not-allowed disabled:opacity-40`}>
              <Play weight="fill" className="size-4" /> {starting ? "Starting…" : "Run scan"}
            </button>
          </div>
          <p className="mt-1 text-caption leading-[1.45] font-medium empty:hidden" aria-live="polite">
            {problem ?? refused}
          </p>
        </footer>
      </section>

      {/* ── Map ── */}
      <div className="relative h-[40dvh] shrink-0 lg:h-auto lg:flex-1">
        <GridMap
          className="absolute inset-0"
          grid={spec ?? PLACEHOLDER}
          points={lattice}
          pins={pins}
          glow={false}
          outline={!!spec}
          business={business ?? undefined}
          onPinClick={(i) => setGrid((cur) => ({ ...cur, disabled: cur.disabled.includes(i) ? cur.disabled.filter((x) => x !== i) : [...cur.disabled, i] }))}
          onCenterDrag={business ? (center) => patch({ center }) : undefined}
          hideCenter={!business}
          fitKey={`${business?.id ?? "none"}|${grid.shape}|${grid.size}|${grid.spacing}|${grid.unit}|${grid.center === null}|${fitNonce}`}
          padding={desktop ? { top: 70, right: 70, bottom: 70, left: 70 } : { top: 34, right: 34, bottom: 34, left: 34 }}
          zoomOut={0.6}
        />
        {!business && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center p-6">
            <div className="rounded-[16px] border border-border bg-surface/92 px-5 py-4 text-center shadow-float backdrop-blur-md">
              <div className="text-small font-semibold">Pick a business to place the grid</div>
            </div>
          </div>
        )}
        {business && (
          <div className="pointer-events-none absolute top-3 left-3 rounded-full border border-border bg-surface/92 px-3 py-1.5 font-mono text-caption shadow-float backdrop-blur-md max-lg:hidden">
            {count} points{offCount > 0 && ` · ${offCount} off`}
          </div>
        )}
      </div>
    </div>
  );
}
