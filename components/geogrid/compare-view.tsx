"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowsLeftRight, CaretLeft, CaretRight, Columns, Warning } from "@phosphor-icons/react";
import { focusRing, SegmentedControl, SelectMenu } from "@/components/ui/controls";
import { Tooltip } from "@/components/ui/tooltip";
import { compareWarnings, fmtDateYear, fmtTime, openLabel, pct, rank1 } from "@/lib/geogrid/format";
import { useMediaQuery } from "@/lib/geogrid/hooks";
import type { ViewSettings } from "@/lib/geogrid/view-settings";
import { activePoints, computeMetrics, ranksOf, sameGrid, scanMetrics, type CompetitorStat, type Metrics } from "@/tools/geogrid/grid";
import { rankPin, type PinDatum } from "@/tools/geogrid/scale";
import { variantLabel } from "@/tools/geogrid/scan";
import type { Scan } from "@/tools/geogrid/types";
import { GridMap, type GridMapHandle } from "./grid-map";
import { Legend } from "./map-chrome";
import { BucketBar } from "./metrics";
import { SourceChip } from "./source-chip";
import { RankDot } from "./summary-card";

type Mode = "date" | "competitor";
type Layout = "side" | "swipe";

/** Scans shown on the timeline: the newest ones, plus A and B wherever they are. */
const TIMELINE = 8;

function pinsFor(scan: Scan, ranks: Map<number, number | null>) {
  const out = new Map<number, PinDatum>();
  for (const p of activePoints(scan.grid)) out.set(p.i, ranks.has(p.i) ? rankPin(ranks.get(p.i)) : { kind: "off", label: "", title: "Not scanned" });
  return out;
}

const Tag = ({ children }: { children: string }) => <span className="grid size-6 shrink-0 place-items-center rounded-full bg-inverse font-mono text-micro font-semibold text-inverse-fg">{children}</span>;

function PaneHead({ tag, title, sub, m }: { tag: string; title: string; sub?: React.ReactNode; m: Metrics }) {
  return (
    <div className="flex items-center gap-3 border-b border-border bg-surface px-4 py-2.5">
      <Tag>{tag}</Tag>
      <div className="min-w-0 flex-1">
        <div className="truncate text-small font-semibold">{title}</div>
        {sub && <div className="truncate text-caption text-fg-muted">{sub}</div>}
      </div>
      <BucketBar m={m} className="hidden w-[120px] sm:flex" />
      <dl className="flex gap-4 text-right">
        {[["Avg", rank1(m.avgRank)], ["Top 3", pct(m.solv)]].map(([k, v]) => (
          <div key={k}>
            <dt className="text-micro font-medium text-fg-muted">{k}</dt>
            <dd className="font-mono text-nav leading-tight font-semibold">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** One side of the swipe header: tag, title, average rank. B mirrors A. */
function HalfHead({ tag, title, m, end = false }: { tag: string; title: string; m: Metrics; end?: boolean }) {
  return (
    <div className={`flex min-w-0 flex-1 items-center gap-2.5 ${end ? "flex-row-reverse text-right" : ""}`}>
      <Tag>{tag}</Tag>
      <div className="min-w-0">
        <div className="truncate text-small font-semibold">{title}</div>
        <div className="font-mono text-caption font-medium whitespace-nowrap">
          {rank1(m.avgRank)} avg<span className="max-sm:hidden"> · {pct(m.solv)} top 3</span>
        </div>
      </div>
    </div>
  );
}

const dayFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });

/**
 * The last few runs of this keyword, oldest to newest, each with its average rank.
 * A and B are marked. Picking an older run than B makes it A; a newer one makes it B.
 */
function Timeline({ scans, aId, bId, onPick }: { scans: Scan[]; aId?: string; bId: string; onPick: (s: Scan) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>("[data-b]")?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [bId]);
  return (
    <div ref={ref} role="group" aria-label="Pick scans to compare" className="scroll-none flex gap-1 overflow-x-auto">
      {scans.map((s) => {
        const tag = s.id === aId ? "A" : s.id === bId ? "B" : null;
        const avg = scanMetrics(s).avgRank;
        return (
          <button
            key={s.id}
            type="button"
            data-b={s.id === bId ? "" : undefined}
            aria-pressed={!!tag}
            aria-label={`${fmtDateYear(s.createdAt)}, average rank ${rank1(avg)}${tag ? `, scan ${tag}` : ""}`}
            onClick={() => !tag && onPick(s)}
            className={`relative flex h-12 shrink-0 flex-col items-center justify-center gap-1 rounded-[10px] px-3 transition-colors ${focusRing} ${tag ? "bg-inverse text-inverse-fg" : "bg-chip hover:bg-selected"}`}
          >
            <span className="flex items-center gap-1 text-caption leading-none font-semibold whitespace-nowrap">
              {tag && <span className="font-mono">{tag} ·</span>}
              {dayFmt.format(new Date(s.createdAt))}
            </span>
            <span className="inline-flex items-center gap-1 font-mono text-micro leading-none">
              <RankDot rank={avg} />
              {rank1(avg)}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** A drag handle that splits one map into A (left of it) and B (right of it). */
function Divider({ pos, onMove, box }: { pos: number; onMove: (pos: number) => void; box: React.RefObject<HTMLDivElement | null> }) {
  const drag = (e: React.PointerEvent) => {
    const r = box.current?.getBoundingClientRect();
    if (r) onMove(Math.min(97, Math.max(3, ((e.clientX - r.left) / r.width) * 100)));
  };
  return (
    <div className="absolute inset-y-0 z-20 w-0" style={{ left: `${pos}%` }}>
      <div className="absolute inset-y-0 -left-px w-[2px] bg-surface shadow-[0_0_0_1px_var(--border-strong)]" />
      <div
        role="slider"
        tabIndex={0}
        aria-label="Split between scan A and scan B"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pos)}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag(e);
        }}
        onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && drag(e)}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
            e.preventDefault();
            onMove(Math.min(97, Math.max(3, pos + (e.key === "ArrowLeft" ? -5 : 5))));
          }
        }}
        className={`absolute top-1/2 left-0 grid h-10 w-10 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize touch-none grid-flow-col place-items-center rounded-full border border-border-strong bg-surface shadow-float ${focusRing}`}
      >
        <CaretLeft weight="bold" className="-mr-1 size-3" />
        <CaretRight weight="bold" className="-ml-1 size-3" />
      </div>
      {/* A wider strip than the line, so the divider is easy to grab anywhere along it. */}
      <div
        aria-hidden
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag(e);
        }}
        onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && drag(e)}
        className="absolute inset-y-0 -left-3 w-6 cursor-ew-resize touch-none"
      />
    </div>
  );
}

/**
 * Date vs date, or you vs a competitor, both drawn as ranks. Side by side (two maps
 * that move together) or swipe (one map, A left of the divider and B right of it).
 * `onPickB` swaps the scan being viewed, which is B.
 */
export function CompareView({ scan, history, stats, settings, onPickB }: { scan: Scan; history: Scan[]; stats: CompetitorStat[]; settings: ViewSettings; onPickB?: (id: string) => void }) {
  const desktop = useMediaQuery("(min-width: 1024px)");
  const others = useMemo(() => history.filter((s) => s.id !== scan.id && s.status !== "running"), [history, scan.id]);
  const rivals = useMemo(() => stats.filter((s) => s.idx !== scan.targetIdx).slice(0, 40), [stats, scan.targetIdx]);
  const [modeState, setMode] = useState<Mode>("date");
  const mode: Mode = modeState === "date" && !others.length ? "competitor" : modeState;
  // Phones stack side-by-side maps; one swipe map reads better there.
  const [layout, setLayout] = useState<Layout>(() => (desktop ? "side" : "swipe"));
  const [split, setSplit] = useState(50);
  const [otherId, setOtherId] = useState<string | null>(null);
  const [rivalKey, setRivalKey] = useState<string | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);

  // Baseline: the scan just before this one, unless the user picked another (older) one.
  const idxInHistory = history.findIndex((s) => s.id === scan.id);
  const picked = others.find((s) => s.id === otherId);
  const base = (picked && picked.createdAt < scan.createdAt ? picked : undefined) ?? (history[idxInHistory - 1]?.status !== "running" ? history[idxInHistory - 1] : undefined) ?? picked ?? others[others.length - 1];
  const rival = rivals.find((r) => scan.places[r.idx].key === rivalKey) ?? rivals[0];

  // Left = A (baseline / you), right = B (this scan / competitor).
  const a = mode === "date" ? base : scan;
  const aIdx = mode === "date" ? (base?.targetIdx ?? 0) : scan.targetIdx;
  const bIdx = mode === "date" ? scan.targetIdx : (rival?.idx ?? scan.targetIdx);
  const aRanks = useMemo(() => (a ? ranksOf(a, aIdx) : new Map<number, number | null>()), [a, aIdx]);
  const bRanks = useMemo(() => ranksOf(scan, bIdx), [scan, bIdx]);
  const comparable = !!a && sameGrid(a.grid, scan.grid);
  const warnings = mode === "date" && a ? compareWarnings(a, scan) : [];

  const aPins = useMemo(() => (a ? pinsFor(a, aRanks) : new Map<number, PinDatum>()), [a, aRanks]);
  const bPins = useMemo(() => pinsFor(scan, bRanks), [scan, bRanks]);

  const tally = useMemo(() => {
    let up = 0, down = 0, same = 0;
    if (!comparable) return null;
    const nf = scan.depth + 1;
    for (const [i, after] of mode === "date" ? bRanks : aRanks) {
      const before = (mode === "date" ? aRanks : bRanks).get(i);
      if (before === undefined) continue;
      const d = (before ?? nf) - (after ?? nf);
      if (d > 0) up++;
      else if (d < 0) down++;
      else same++;
    }
    return { up, down, same };
  }, [comparable, scan.depth, mode, aRanks, bRanks]);

  const aM = useMemo(() => computeMetrics([...aRanks.values()], a?.depth ?? scan.depth), [aRanks, a, scan.depth]);
  const bM = useMemo(() => computeMetrics([...bRanks.values()], scan.depth), [bRanks, scan.depth]);
  const aPoints = useMemo(() => (a ? activePoints(a.grid) : []), [a]);
  const bPoints = useMemo(() => activePoints(scan.grid), [scan.grid]);

  // The last few runs, with A and B always on it.
  const timeline = useMemo(() => {
    const done = history.filter((s) => s.status !== "running" || s.id === scan.id);
    const keep = new Set(done.slice(-TIMELINE).map((s) => s.id));
    keep.add(scan.id);
    if (base) keep.add(base.id);
    return done.filter((s) => keep.has(s.id));
  }, [history, scan.id, base]);

  /* Keep the two cameras locked together. In swipe mode they are one picture, so always. */
  const [left, setLeft] = useState<GridMapHandle | null>(null);
  const [right, setRight] = useState<GridMapHandle | null>(null);
  const syncing = useRef(false);
  const linked = comparable || layout === "swipe";
  useEffect(() => {
    if (!left || !right || !linked) return;
    const link = (from: GridMapHandle, to: GridMapHandle) => {
      const fn = () => {
        if (syncing.current) return;
        syncing.current = true;
        to.map.jumpTo({ center: from.map.getCenter(), zoom: from.map.getZoom() });
        syncing.current = false;
      };
      from.map.on("move", fn);
      return () => void from.map.off("move", fn);
    };
    const off1 = link(left, right);
    const off2 = link(right, left);
    return () => {
      off1();
      off2();
    };
  }, [left, right, linked]);

  const pad = desktop ? { top: 44, right: 44, bottom: 60, left: 44 } : { top: 30, right: 22, bottom: 30, left: 22 };
  const fit = (s: Scan) => `${s.grid.size}|${s.grid.spacing}|${s.grid.unit}|${s.grid.center.lat}|${s.grid.center.lng}`;
  const sel = selected !== null ? { a: aRanks.get(selected), b: bRanks.get(selected) } : null;
  const fmt = (r: number | null | undefined) => (r === undefined ? "n/a" : r === null ? "not found" : `#${r}`);
  const onPin = (i: number) => setSelected((c) => (c === i ? null : i));

  const aTitle = a ? (mode === "date" ? fmtDateYear(a.createdAt) : `${scan.business.name} (you)`) : "";
  const bTitle = mode === "date" ? fmtDateYear(scan.createdAt) : scan.places[bIdx].name;

  const showTimeline = mode === "date" && timeline.length > 1;
  const pickFromTimeline = (s: Scan) => {
    if (s.createdAt < scan.createdAt) setOtherId(s.id);
    else onPickB?.(s.id);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto rounded-card border border-border bg-surface shadow-float lg:overflow-hidden">
      <section aria-label="Comparison settings" className="relative z-30 flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border px-3 py-2.5 lg:px-4">
        <SegmentedControl label="Compare" value={mode} onChange={setMode} options={[{ value: "date", label: "Dates" }, { value: "competitor", label: "Competitor" }]} />
        <SegmentedControl
          label="Layout"
          value={layout}
          onChange={setLayout}
          options={[
            { value: "side", label: desktop ? "Side by side" : <Columns weight="fill" className="size-4" aria-label="Side by side" />, title: "Side by side" },
            { value: "swipe", label: desktop ? "Swipe" : <ArrowsLeftRight weight="bold" className="size-4" aria-label="Swipe" />, title: "One map with a divider" },
          ]}
        />
        {mode === "date" && base && (
          <SelectMenu label="Compare against" value={base.id} onChange={setOtherId} options={[...others].filter((h) => h.createdAt < scan.createdAt).reverse().map((h) => ({ value: h.id, label: `${fmtDateYear(h.createdAt)}, ${fmtTime(h.createdAt)}`, sub: `${fmtTime(h.createdAt)} · ${h.openAtScan === null ? "status unknown" : h.openAtScan ? "open" : "closed"}`, hint: rank1(scanMetrics(h).avgRank) }))} />
        )}
        {mode === "competitor" && rival && (
          <SelectMenu label="Competitor" value={scan.places[rival.idx].key} onChange={setRivalKey} options={rivals.map((r) => ({ value: scan.places[r.idx].key, label: scan.places[r.idx].name, hint: r.avgRank.toFixed(1), sub: `Top 3 at ${pct(r.solv)} of points` }))} />
        )}
        {warnings.length > 0 && (
          <Tooltip focusable width={300} content={warnings.join(" ")}>
            <span className="inline-flex h-7 items-center gap-1.5 rounded-full bg-warn-soft px-2.5 text-caption font-medium whitespace-nowrap text-warn">
              <Warning weight="fill" className="size-3.5" />
              Not like-for-like
            </span>
          </Tooltip>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-x-4 gap-y-1 text-small font-medium">
          {sel ? (
            <span className="font-mono">
              {fmt(sel.a)} {mode === "date" ? "→" : "vs"} {fmt(sel.b)}
            </span>
          ) : tally ? (
            <>
              <span><b className="font-mono font-medium text-good">{tally.up}</b> {mode === "date" ? "improved" : "you lead"}</span>
              <span><b className="font-mono font-medium text-bad">{tally.down}</b> {mode === "date" ? "dropped" : "they lead"}</span>
              <span><b className="font-mono font-medium text-fg">{tally.same}</b> {mode === "date" ? "unchanged" : "tied"}</span>
            </>
          ) : null}
          {!showTimeline && (
            <span className="max-sm:hidden">
              <SourceChip scan={scan} />
            </span>
          )}
        </div>
      </section>

      {showTimeline && (
        <div className="flex items-center gap-3 border-b border-border px-3 py-2 lg:px-4">
          <div className="min-w-0 flex-1">
            <Timeline scans={timeline} aId={base?.id} bId={scan.id} onPick={pickFromTimeline} />
          </div>
          <span className="shrink-0 max-sm:hidden">
            <SourceChip scan={scan} />
          </span>
        </div>
      )}

      {!a ? (
        <div className="grid flex-1 place-items-center p-8 text-center text-small font-medium">Run this keyword a second time to compare dates.</div>
      ) : layout === "swipe" ? (
        <div className="flex min-h-[70dvh] flex-1 flex-col lg:min-h-0">
          <div className="flex items-center gap-4 border-b border-border px-4 py-2.5">
            <HalfHead tag="A" title={aTitle} m={aM} />
            <HalfHead tag="B" title={bTitle} m={bM} end />
          </div>
          <div ref={box} className="relative flex-1 overflow-hidden">
            <GridMap className="absolute inset-0" grid={a.grid} points={aPoints} pins={aPins} glow={settings.glow} palette={settings.palette} business={a.business} padding={pad} fitKey={fit(a)} selected={selected} onPinClick={onPin} onReady={setLeft} />
            <div className="absolute inset-0 z-10" style={{ clipPath: `inset(0 0 0 ${split}%)` }}>
              <GridMap className="absolute inset-0" grid={scan.grid} points={bPoints} pins={bPins} glow={settings.glow} palette={settings.palette} business={scan.business} padding={pad} fitKey={fit(scan)} selected={selected} onPinClick={onPin} onReady={setRight} />
            </div>
            <Divider pos={split} onMove={setSplit} box={box} />
            <Legend depth={a.depth} className="absolute bottom-3 left-3 z-20 max-lg:hidden" />
          </div>
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-2">
          <div className="flex min-h-[46dvh] flex-col lg:min-h-0">
            <PaneHead tag="A" title={aTitle} sub={mode === "date" ? `${fmtTime(a.createdAt)} · ${openLabel(a.openAtScan)}` : `“${scan.keyword}” · ${fmtDateYear(scan.createdAt)} · ${variantLabel(scan)}`} m={aM} />
            <div className="relative flex-1">
              <GridMap className="absolute inset-0" grid={a.grid} points={aPoints} pins={aPins} glow={settings.glow} palette={settings.palette} business={a.business} padding={pad} fitKey={fit(a)} selected={selected} onPinClick={onPin} onReady={setLeft} />
              <Legend depth={a.depth} className="absolute bottom-3 left-3 z-10 max-lg:hidden" />
            </div>
          </div>
          <div className="flex min-h-[46dvh] flex-col border-border max-lg:border-t lg:min-h-0 lg:border-l">
            <PaneHead tag="B" title={bTitle} sub={mode === "date" ? `${fmtTime(scan.createdAt)} · ${openLabel(scan.openAtScan)}` : scan.places[bIdx].category} m={bM} />
            <div className="relative flex-1">
              <GridMap className="absolute inset-0" grid={scan.grid} points={bPoints} pins={bPins} glow={settings.glow} palette={settings.palette} business={scan.business} padding={pad} fitKey={fit(scan)} selected={selected} onPinClick={onPin} onReady={setRight} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
