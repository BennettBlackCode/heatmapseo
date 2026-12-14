"use client";

import Link from "next/link";
import { PageCrumb } from "@/components/shell-context";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, BracketsCurly, CaretDown, CaretLeft, CaretRight, Check, CircleNotch, Columns, DotsThree, DownloadSimple, ImageSquare, LinkSimple, MagnifyingGlass, MapTrifold, Plus, SquaresFour, Table, Trash, X } from "@phosphor-icons/react";
import { focusRing, SegmentedControl, btnOutline, btnPrimary as uiBtnPrimary } from "@/components/ui/controls";
import { Popover } from "@/components/ui/popover";
import { InfoTip, Tooltip } from "@/components/ui/tooltip";
import { captionFor, download, fileSlug, mapPng, scanCsv, scanJson } from "@/lib/geogrid/export";
import { fmtDate, fmtDateYear, fmtTime, pct, rank1 } from "@/lib/geogrid/format";
import { historyOf, keywordsOf, siblingOf, useConfig, useMediaQuery, useScans } from "@/lib/geogrid/hooks";
import { isRunning, resumeScan } from "@/lib/geogrid/runner";
import { scheduleOf, scheduleStore, useSchedules } from "@/lib/geogrid/schedules";
import { scanStore } from "@/lib/geogrid/store";
import { useViewSettings } from "@/lib/geogrid/view-settings";
import { activePoints, competitorStats, computeMetrics, describeGrid, fmtUsd, ranksOf, sameGrid, scanMetrics } from "@/tools/geogrid/grid";
import { rankColors, rankPin, type PinDatum } from "@/tools/geogrid/scale";
import { failedCount } from "@/tools/geogrid/scan";
import type { Scan } from "@/tools/geogrid/types";
import { CompareView } from "./compare-view";
import { CompetitorList, PointPanel, SidePanel } from "./drawer";
import { GridMap, type GridMapHandle } from "./grid-map";
import { CompetitorsButton, MapControls } from "./map-chrome";
import { RankPin } from "./rank-pin";
import { RepeatChip } from "./repeat-chip";
import { ShareDialog } from "./share-dialog";
import { SourceChip } from "./source-chip";
import { OpenChip, SummaryCard } from "./summary-card";
import { MapSkeleton } from "@/components/ui/skeleton";

export const btnGhost = btnOutline;
export const btnPrimary = uiBtnPrimary;
const iconBtn = `grid size-8 shrink-0 place-items-center rounded-full transition-colors hover:bg-hover disabled:opacity-35 disabled:hover:bg-transparent ${focusRing}`;
/** The slim bar across the top of the map. */
export const floatBar = "absolute inset-x-2 top-2 z-30 rounded-[18px] border border-border bg-surface shadow-float sm:inset-x-3 sm:top-3 dark:border-border-strong";
const pill = "gg-fade-up pointer-events-auto rounded-full border border-border bg-surface shadow-float dark:border-border-strong";

const Skeleton = () => <MapSkeleton bar={floatBar} />;

/** Minutes and seconds since a time, ticking. */
function Elapsed({ since }: { since: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const s = Math.max(0, Math.floor((now - new Date(since).getTime()) / 1000));
  return <span> · {Math.floor(s / 60)}:{String(s % 60).padStart(2, "0")}</span>;
}

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="grid h-full place-items-center p-8 text-center">
      <div className="max-w-[340px]">
        <div className="mx-auto grid size-12 place-items-center rounded-full bg-chip">
          <MagnifyingGlass weight="bold" className="size-5" />
        </div>
        <h1 className="mt-4 text-h2 font-semibold">{title}</h1>
        <p className="mt-1.5 text-small leading-[1.5] text-fg-muted">{children}</p>
        <Link href="/tools/geogrid" className={`${btnPrimary} mt-5`}>
          All scans
        </Link>
      </div>
    </div>
  );
}

export function ScanView({ initialId }: { initialId: string }) {
  const { scans, loaded } = useScans();
  const config = useConfig();
  const [id, setId] = useState(initialId);
  const [failed, setFailed] = useState<string | null>(null);
  /** A scan picked but still loading: the current one stays up, marked as loading, until it arrives. */
  const [pending, setPending] = useState<string | null>(null);
  const scan = scans.find((s) => s.id === id);
  const lite = !!scan?.lite;

  // Lists from the server are summaries; this screen needs the whole scan.
  useEffect(() => {
    if (!lite) return;
    let alive = true;
    void scanStore.ensureFull(id).then((full) => alive && (!full || full.lite) && setFailed(id));
    return () => {
      alive = false;
    };
  }, [id, lite]);

  if (!loaded) return <Skeleton />;
  if (!scan) {
    return (
      <Notice title="Scan not found">
        {config?.storage === "d1" ? "It may have been deleted." : "Scans are stored in this browser, so a link from another device won't open here. Export the scan as JSON there and import it on the scans page."}
      </Notice>
    );
  }
  if (scan.lite) return failed === id ? <Notice title="Couldn't load this scan">The server didn&apos;t return it. Check your connection and reload.</Notice> : <Skeleton />;
  return (
    <ScanScreen
      scan={scan}
      scans={scans}
      canShare={config?.storage === "d1"}
      loading={pending !== null}
      onPick={(next) => {
        // Swap without a navigation, so the map stays put. Usually the scan is loaded already.
        const show = () => {
          setPending(null);
          setId(next);
          window.history.replaceState(null, "", `/tools/geogrid/${next}${window.location.search}`);
        };
        if (!scanStore.get(next)?.lite) return show();
        setPending(next);
        void scanStore.ensureFull(next).then(show);
      }}
    />
  );
}

/** Previous / date / next. The date opens the full history. */
function DateStepper({ scan, history, onPick, compact }: { scan: Scan; history: Scan[]; onPick: (id: string) => void; compact: boolean }) {
  const at = history.findIndex((s) => s.id === scan.id);
  const older = history[at - 1] as Scan | undefined;
  const newer = history[at + 1] as Scan | undefined;
  const avg = (s: Scan) => (s.status === "running" ? null : scanMetrics(s).avgRank);

  return (
    <div className="flex items-center gap-0.5">
      <button type="button" aria-label="Previous scan" disabled={!older} onClick={() => older && onPick(older.id)} className={iconBtn}>
        <CaretLeft weight="bold" className="size-3.5" />
      </button>
      <Popover
        align="center"
        panelClassName="w-[296px] max-w-[calc(100vw-24px)] p-1.5"
        trigger={(props) => (
          <button type="button" {...props} aria-label={`Scan date: ${fmtDateYear(scan.createdAt)}, ${fmtTime(scan.createdAt)}`} className={`flex h-10 items-center justify-center rounded-[12px] px-1.5 transition-colors hover:bg-hover sm:px-2.5 ${focusRing}`}>
            <span className="flex items-center gap-1.5 whitespace-nowrap">
              <span className="text-nav leading-none font-semibold">{compact ? fmtDate(scan.createdAt) : fmtDateYear(scan.createdAt)}</span>
              {!compact && <span className="font-mono text-small leading-none">{fmtTime(scan.createdAt)}</span>}
              <CaretDown weight="bold" className="size-3" />
            </span>
          </button>
        )}
      >
        {(close) => (
          <div role="listbox" aria-label="Scan date" className="scroll-quiet max-h-[340px] overflow-y-auto">
            {[...history].reverse().map((h) => {
              const on = h.id === scan.id;
              const a = avg(h);
              return (
                <button
                  key={h.id}
                  type="button"
                  role="option"
                  aria-selected={on}
                  onClick={() => {
                    if (!on) onPick(h.id);
                    close();
                  }}
                  className={`flex w-full items-center gap-3 rounded-[10px] px-2.5 py-2 text-left transition-colors ${focusRing} ${on ? "bg-selected" : "hover:bg-hover"}`}
                >
                  <RankPin size={30} datum={a === null ? rankPin(h.status === "running" ? undefined : null) : { kind: "rank", label: a >= 10 ? a.toFixed(0) : a.toFixed(1), ...rankColors(a) }} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-small font-semibold">{fmtDateYear(h.createdAt)}</span>
                    <span className="block font-mono text-caption text-fg-muted">
                      {fmtTime(h.createdAt)}
                      {h.openAtScan !== null && <span className="font-sans"> · {h.openAtScan ? "Open" : "Closed"}</span>}
                    </span>
                  </span>
                  <Check weight="bold" className={`size-3.5 shrink-0 ${on ? "" : "invisible"}`} />
                </button>
              );
            })}
          </div>
        )}
      </Popover>
      <button type="button" aria-label="Next scan" disabled={!newer} onClick={() => newer && onPick(newer.id)} className={iconBtn}>
        <CaretRight weight="bold" className="size-3.5" />
      </button>
    </div>
  );
}

function ScanScreen({ scan, scans, onPick, canShare, loading }: { scan: Scan; scans: Scan[]; onPick: (id: string) => void; canShare: boolean; loading: boolean }) {
  const { saveError } = useScans();
  const schedule = scheduleOf(useSchedules(), scan);
  const router = useRouter();
  const settings = useViewSettings();
  const desktop = useMediaQuery("(min-width: 1024px)");
  const [view, setViewState] = useState<"map" | "compare">(() => (new URLSearchParams(window.location.search).get("view") === "compare" ? "compare" : "map"));
  const [viewKey, setViewKey] = useState<string | null>(null);
  const [point, setPoint] = useState<number | null>(null);
  const [rivalsOpen, setRivalsOpenState] = useState(false);
  /** The competitor whose ranks sit on the map beside the subject's. */
  const [overlayKey, setOverlayKey] = useState<string | null>(null);
  const setRivalsOpen = setRivalsOpenState;
  const [handle, setHandle] = useState<GridMapHandle | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [sharing, setSharing] = useState(false);

  const setView = (v: "map" | "compare") => {
    setViewState(v);
    window.history.replaceState(null, "", v === "compare" ? "?view=compare" : window.location.pathname);
  };

  const history = useMemo(() => historyOf(scans, scan), [scans, scan]);
  const keywords = useMemo(() => keywordsOf(scans, scan.business.id, scan), [scans, scan]);
  const sibling = useMemo(() => siblingOf(scans, scan), [scans, scan]);
  const dateOptions = useMemo(() => history.map((h) => ({ id: h.id, createdAt: h.createdAt, avgRank: h.status === "running" ? null : scanMetrics(h).avgRank })), [history]);
  const keywordOptions = useMemo(() => keywords.map((k) => ({ id: k.id, keyword: k.keyword, avgRank: scanMetrics(k).avgRank })), [keywords]);
  const prev = history[history.findIndex((s) => s.id === scan.id) - 1] as Scan | undefined;
  // The previous scan powers per-listing changes in the point panel, which need its full data.
  const prevId = prev?.lite ? prev.id : null;
  useEffect(() => {
    if (prevId) void scanStore.ensureFull(prevId);
  }, [prevId]);
  // Load the other keywords and the neighbouring dates ahead of time, so switching to one is instant.
  const at = history.findIndex((s) => s.id === scan.id);
  const ahead = [...keywords, history[at - 1], history[at + 1]].filter((s): s is Scan => !!s?.lite).map((s) => s.id).join(",");
  useEffect(() => {
    if (ahead) for (const id of ahead.split(",")) void scanStore.ensureFull(id);
  }, [ahead]);

  const found = viewKey ? scan.places.findIndex((p) => p.key === viewKey) : -1;
  const viewIdx = found === -1 ? scan.targetIdx : found;
  const asCompetitor = viewIdx !== scan.targetIdx;
  const subject = scan.places[viewIdx];

  const points = useMemo(() => activePoints(scan.grid), [scan.grid]);
  const ranks = useMemo(() => ranksOf(scan, viewIdx), [scan, viewIdx]);
  const running = scan.status === "running";
  // A scheduled run fills in on the server; ask for it again until it is done.
  const collecting = running && !!scan.queued;
  useEffect(() => {
    if (!collecting) return;
    // Ask the server to collect what's ready now rather than at its next 2-minute tick, then show it.
    const tick = () => void fetch("/api/geogrid/scans/collect", { method: "POST" }).catch(() => undefined).finally(() => void scanStore.reload(scan.id));
    const t = setInterval(tick, 20_000);
    return () => {
      clearInterval(t);
      void scheduleStore.refresh();
    };
  }, [collecting, scan.id]);
  const pins = useMemo(() => {
    const failed = new Set(scan.points.filter((p) => p.error).map((p) => p.i));
    const out = new Map<number, PinDatum>();
    for (const p of points) {
      if (failed.has(p.i)) out.set(p.i, { kind: "error", label: "!", title: "This point failed" });
      else if (ranks.has(p.i)) out.set(p.i, rankPin(ranks.get(p.i)));
      else out.set(p.i, running ? rankPin(undefined) : { kind: "off", label: "", title: "Not scanned" });
    }
    return out;
  }, [points, ranks, scan.points, running]);

  const metrics = useMemo(() => computeMetrics([...ranks.values()], scan.depth), [ranks, scan.depth]);
  const prevMetrics = useMemo(() => {
    if (!prev || running) return null;
    const idx = prev.places.findIndex((p) => p.key === subject.key);
    // A lite scan only knows the business's own ranks.
    if (prev.lite && idx !== prev.targetIdx) return null;
    return idx === -1 ? null : scanMetrics(prev, idx);
  }, [prev, subject.key, running]);
  const stats = useMemo(() => competitorStats(scan), [scan]);

  const layered = overlayKey ? scan.places.findIndex((p) => p.key === overlayKey) : -1;
  const overlayIdx = layered !== -1 && layered !== viewIdx ? layered : null;
  const overlayRanks = useMemo(() => (overlayIdx === null ? null : ranksOf(scan, overlayIdx)), [scan, overlayIdx]);
  const overlay = useMemo(() => {
    if (!overlayRanks) return null;
    const out = new Map<number, PinDatum>();
    for (const [i, r] of overlayRanks) out.set(i, rankPin(r));
    return out;
  }, [overlayRanks]);
  /** Head to head: points where the subject ranks better, worse, or the same as the overlaid competitor. */
  const versus = useMemo(() => {
    if (!overlayRanks) return null;
    const nf = scan.depth + 1;
    let ahead = 0, behind = 0, tied = 0;
    for (const [i, r] of ranks) {
      const o = overlayRanks.get(i);
      if (o === undefined) continue;
      const d = (o ?? nf) - (r ?? nf);
      if (d > 0) ahead++;
      else if (d < 0) behind++;
      else tied++;
    }
    return { ahead, behind, tied };
  }, [ranks, overlayRanks, scan.depth]);

  const failed = failedCount(scan);
  const done = scan.points.length;
  const selectedPoint = point !== null && points.some((p) => p.i === point) ? point : null;
  const panelOpen = selectedPoint !== null || rivalsOpen;

  const pick = (id: string) => {
    const next = scans.find((s) => s.id === id);
    if (next && !sameGrid(next.grid, scan.grid)) setPoint(null);
    onPick(id);
  };
  const viewAs = (idx: number) => setViewKey(idx === scan.targetIdx || idx === viewIdx ? null : scan.places[idx].key);

  const run = async (label: string, fn: () => Promise<void> | void) => {
    setBusy(label);
    try {
      await fn();
    } finally {
      setBusy(null);
    }
  };
  const exportPng = () =>
    handle &&
    run("png", async () => {
      const caption = captionFor(scan, viewIdx, [["Avg rank", rank1(metrics.avgRank)], ["Top 3", pct(metrics.solv)], ["Visibility", pct(metrics.visibility)], ["Found", pct(metrics.foundPct)]]);
      download(`${fileSlug(scan)}.png`, await mapPng(handle, caption));
    });

  const shareBlocked = !canShare ? "Share links need server storage (a D1 database)." : scan.id.startsWith("demo-") ? "Sample scans can't be shared. Run your own scan first." : running ? "Wait for the scan to finish." : null;
  const item = `flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-left text-small font-medium hover:bg-hover disabled:opacity-50 disabled:hover:bg-transparent ${focusRing}`;

  const shareButton = (
    <button type="button" aria-disabled={!!shareBlocked} onClick={() => !shareBlocked && setSharing(true)} className={`${btnPrimary} w-full ${shareBlocked ? "cursor-not-allowed opacity-45 hover:opacity-45" : ""}`}>
      <LinkSimple weight="bold" className="size-4" /> Share
      {scan.shareToken && <i className="size-1.5 rounded-full bg-good" aria-label="Link is on" />}
    </button>
  );

  const actions = (
    <>
      {shareBlocked ? (
        <Tooltip content={shareBlocked} width={220} className="flex min-w-0 flex-1">
          {shareButton}
        </Tooltip>
      ) : (
        <span className="flex min-w-0 flex-1">{shareButton}</span>
      )}
      <Popover
        side="top"
        className="min-w-0 flex-1"
        panelClassName="w-[224px] p-1.5"
        trigger={(props) => (
          <button type="button" {...props} className={`${btnGhost} w-full`}>
            <DownloadSimple weight="bold" className="size-4" /> Export
          </button>
        )}
      >
        {(close) => (
          <>
            <button type="button" className={item} disabled={!handle || view !== "map" || busy === "png"} onClick={() => void exportPng()?.then(close)}>
              <ImageSquare weight="fill" className="size-4" />
              {busy === "png" ? "Rendering…" : "Map image (PNG)"}
            </button>
            {canShare && !scan.id.startsWith("demo-") && (
              <a href={`/api/geogrid/scans/${encodeURIComponent(scan.id)}/heatmap.png?download=1`} download className={item} onClick={() => close()}>
                <SquaresFour weight="fill" className="size-4" />
                Heatmap image (PNG)
              </a>
            )}
            <button type="button" className={item} onClick={() => { download(`${fileSlug(scan)}.csv`, new Blob([scanCsv(scan, viewIdx)], { type: "text/csv" })); close(); }}>
              <Table weight="fill" className="size-4" />
              Points (CSV)
            </button>
            <button type="button" className={item} onClick={() => { download(`${fileSlug(scan)}.json`, new Blob([scanJson(scan)], { type: "application/json" })); close(); }}>
              <BracketsCurly weight="fill" className="size-4" />
              Full scan (JSON)
            </button>
          </>
        )}
      </Popover>
      <Popover
        side="top"
        align="end"
        panelClassName="w-[264px] p-1.5"
        trigger={(props) => (
          <button type="button" {...props} aria-label="More" className={`${iconBtn} !size-9 border border-border-strong`}>
            <DotsThree weight="bold" className="size-5" />
          </button>
        )}
      >
        <dl className="space-y-1.5 px-2.5 pt-2 pb-2.5 text-small">
          <div className="flex justify-between gap-3">
            <dt className="font-medium">Grid</dt>
            <dd className="text-right font-mono">{describeGrid(scan.grid)}</dd>
          </div>
          {scan.provider !== "mock" && scan.cost > 0 && (
            <div className="flex justify-between gap-3">
              <dt className="font-medium">Cost</dt>
              <dd className="font-mono">
                {scan.costSource === "actual" ? "" : "≈ "}
                {fmtUsd(scan.cost)}
              </dd>
            </div>
          )}
        </dl>
        <div className="mb-1 border-t border-border" />
        <Link href={`/tools/geogrid/new?from=${scan.id}`} className={item}>
          <Plus weight="bold" className="size-4" />
          New scan like this
        </Link>
        <button
          type="button"
          className={`${item} ${confirmDelete ? "text-bad" : ""}`}
          onClick={() => {
            if (!confirmDelete) return setConfirmDelete(true);
            void scanStore.remove(scan.id);
            router.push("/tools/geogrid");
          }}
          onBlur={() => setConfirmDelete(false)}
        >
          <Trash weight="fill" className="size-4" />
          {confirmDelete ? "Click again to delete" : "Delete scan"}
        </button>
      </Popover>
    </>
  );

  return (
    <div data-palette={settings.palette} className="relative h-full overflow-hidden bg-bg">
      {view === "map" && (
        <GridMap
          className="absolute inset-0"
          grid={scan.grid}
          points={points}
          pins={pins}
          glow={settings.glow}
          palette={settings.palette}
          selected={selectedPoint}
          onPinClick={(i) => setPoint((cur) => (cur === i ? null : i))}
          business={scan.business}
          spot={asCompetitor && subject.lat != null && subject.lng != null ? { lat: subject.lat, lng: subject.lng, label: subject.name } : null}
          overlay={overlay}
          popKey={`${scan.id}|${subject.name}`}
          fitKey={`${scan.grid.size}|${scan.grid.spacing}|${scan.grid.unit}|${scan.grid.center.lat}|${scan.grid.center.lng}`}
          padding={desktop ? { top: 142, right: panelOpen ? 420 : 76, bottom: 48, left: 400 } : { top: 84, right: 22, bottom: 190, left: 22 }}
          zoomOut={desktop ? 0.35 : 0}
          onReady={setHandle}
        />
      )}

      <PageCrumb page={scan.business.name} />
      {/* ── Top bar ── */}
      <header className={`${floatBar} flex h-[52px] items-center justify-between gap-1 px-1.5 sm:px-2 lg:grid lg:grid-cols-[1fr_auto_1fr]`}>
        <div className="flex min-w-0 items-center">
          <Link href="/tools/geogrid" aria-label="All scans" className={`inline-flex h-9 items-center gap-2 rounded-full px-2.5 text-small font-medium transition-colors hover:bg-hover ${focusRing}`}>
            <ArrowLeft weight="bold" className="size-4" />
            <span className="max-lg:hidden">Scans</span>
          </Link>
        </div>
        <div className="flex items-center gap-2">
          <DateStepper scan={scan} history={history} onPick={pick} compact={!desktop} />
          <OpenChip open={scan.openAtScan} className="max-lg:hidden" />
        </div>
        <div className="flex min-w-0 items-center justify-end gap-1.5 sm:gap-2">
          <SegmentedControl
            size={desktop ? "md" : "sm"}
            label="View"
            value={view}
            onChange={setView}
            options={
              desktop
                ? [{ value: "map", label: "Map" }, { value: "compare", label: "Compare" }]
                : [{ value: "map", label: <MapTrifold weight="fill" className="size-4" aria-label="Map" /> }, { value: "compare", label: <Columns weight="fill" className="size-4" aria-label="Compare" /> }]
            }
          />
        </div>
      </header>

      {view === "compare" ? (
        <div className="absolute inset-0 flex flex-col px-2 pt-[68px] pb-2 sm:px-3 sm:pt-[76px] sm:pb-3">
          <CompareView scan={scan} history={history} stats={stats} settings={settings} onPickB={pick} />
        </div>
      ) : (
        <>
          {/* ── Status ── */}
          {/* Phones: below the Competitors button, which shares the top row. */}
          <div className={`pointer-events-none absolute inset-x-0 top-[114px] z-10 flex flex-col items-center gap-2 px-3 sm:top-[76px] lg:pl-[372px] ${desktop && panelOpen ? "lg:pr-[440px]" : ""}`}>
            {running && (
              <div className={`${pill} w-[min(300px,100%)] !rounded-[14px] px-3.5 py-2.5`} role="status">
                <div className="flex items-center justify-between gap-3 text-small font-medium">
                  <span className="flex items-center gap-1.5">
                    <CircleNotch weight="bold" className="size-3.5 animate-spin text-accent motion-reduce:animate-none" />
                    {collecting && done === 0 ? "Waiting on Google" : "Scanning"}
                    {collecting && <InfoTip label="server scan">This scan runs on the server, so you can close this page. Results usually arrive within 3 to 8 minutes.</InfoTip>}
                  </span>
                  <span className="font-mono">
                    {done} / {scan.total}
                    {collecting && <Elapsed since={scan.createdAt} />}
                  </span>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-track">
                  <div className="run-bar h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${Math.max(4, (done / Math.max(1, scan.total)) * 100)}%` }} />
                </div>
              </div>
            )}
            {!running && (scan.status === "partial" || failed > 0) && (
              <div className={`${pill} flex items-center gap-3 py-1.5 pr-1.5 pl-4 text-small font-medium`} role="status">
                <span>{failed > 0 ? `${failed} point${failed === 1 ? "" : "s"} failed` : `Stopped at ${done} of ${scan.total}`}</span>
                <button type="button" className={`${btnPrimary} h-7 px-3 text-caption`} disabled={isRunning(scan.id)} onClick={() => resumeScan(scan.id)}>
                  {failed > 0 ? "Retry" : "Resume"}
                </button>
              </div>
            )}
            {saveError && (
              <div role="alert" className={`${pill} px-4 py-1.5 text-small font-medium text-bad`}>
                Not saved: {saveError}
              </div>
            )}
            {overlayIdx !== null && versus && (
              <div className={`${pill} flex max-w-full items-center gap-2.5 py-1.5 pr-1.5 pl-3 text-small font-medium`}>
                <i className="size-3 shrink-0 rounded-full bg-rival ring-2 ring-pin-ring" aria-hidden />
                <span className="min-w-0 truncate">{scan.places[overlayIdx].name}</span>
                <Tooltip focusable width={236} content={`${asCompetitor ? subject.name : "You"} rank higher at ${versus.ahead} points and lower at ${versus.behind}${versus.tied ? `, tied at ${versus.tied}` : ""}. Their rank is the blue badge on each pin.`}>
                  <span className="shrink-0 font-mono whitespace-nowrap">
                    <b className="font-semibold text-good">{versus.ahead}</b>
                    <span className="px-0.5">–</span>
                    <b className="font-semibold text-bad">{versus.behind}</b>
                  </span>
                </Tooltip>
                <button type="button" aria-label="Hide the overlay" onClick={() => setOverlayKey(null)} className={`grid size-7 shrink-0 place-items-center rounded-full hover:bg-hover ${focusRing}`}>
                  <X weight="bold" className="size-3" />
                </button>
              </div>
            )}
            {asCompetitor && (
              <div className="gg-fade-up pointer-events-auto flex max-w-full items-center gap-2 rounded-full bg-inverse py-1.5 pr-1.5 pl-4 text-small font-medium text-inverse-fg shadow-float">
                <span className="truncate">{subject.name}</span>
                <button type="button" aria-label={`Back to ${scan.business.name}`} onClick={() => setViewKey(null)} className={`grid size-7 shrink-0 place-items-center rounded-full bg-inverse-fg/15 hover:bg-inverse-fg/25 ${focusRing}`}>
                  <X weight="bold" className="size-3" />
                </button>
              </div>
            )}
          </div>

          {/* ── Map controls ── */}
          <div className={`absolute top-[68px] z-10 flex flex-col items-end gap-2 transition-[right] duration-300 sm:top-[76px] ${desktop && panelOpen ? "right-[396px]" : "right-2 sm:right-3"}`}>
            {!panelOpen && <CompetitorsButton count={stats.length} onClick={() => setRivalsOpen(true)} />}
            <MapControls handle={handle} grid={scan.grid} />
          </div>

          <SummaryCard
            name={subject.name}
            rating={subject.rating}
            reviews={subject.reviews}
            demo={scan.provider === "mock"}
            loading={loading}
            keywords={keywordOptions}
            currentKeywordId={keywords.find((k) => k.keyword === scan.keyword)?.id ?? scan.id}
            onPickKeyword={pick}
            dates={dateOptions}
            currentScanId={scan.id}
            onPickDate={pick}
            m={metrics}
            prev={prevMetrics}
            since={prev ? fmtDate(prev.createdAt) : undefined}
            depth={scan.depth}
            status={desktop ? undefined : <OpenChip open={scan.openAtScan} />}
            meta={
              asCompetitor ? undefined : (
                <>
                  <SourceChip scan={scan} sibling={sibling} onPick={pick} />
                  {schedule && <RepeatChip schedule={schedule} />}
                </>
              )
            }
            actions={actions}
            sheet={!desktop}
          />

          {panelOpen && (
            <SidePanel label={selectedPoint !== null ? "Results at this point" : "Competitors"} sheet={!desktop}>
              {selectedPoint !== null ? (
                <PointPanel key={selectedPoint} scan={scan} pointI={selectedPoint} viewIdx={viewIdx} prev={prev && !prev.lite && sameGrid(prev.grid, scan.grid) ? prev : undefined} onClose={() => setPoint(null)} onView={viewAs} />
              ) : (
                <CompetitorList scan={scan} stats={stats} viewIdx={viewIdx} onView={viewAs} onClose={() => setRivalsOpen(false)} overlayIdx={overlayIdx} onOverlay={(idx) => setOverlayKey((cur) => (cur === scan.places[idx].key ? null : scan.places[idx].key))} />
              )}
            </SidePanel>
          )}
        </>
      )}
      {sharing && <ShareDialog scan={scan} keywords={keywords.length} onClose={() => setSharing(false)} />}
    </div>
  );
}
