"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Star } from "@phosphor-icons/react";
import { DemoBadge, focusRing } from "@/components/ui/controls";
import { Popover } from "@/components/ui/popover";
import { InfoTip, Tooltip } from "@/components/ui/tooltip";
import { rank1 } from "@/lib/geogrid/format";
import type { Metrics } from "@/tools/geogrid/grid";
import { rankColors } from "@/tools/geogrid/scale";
import { BucketBar, BucketLegend, Delta, Donut, metricSpecs } from "./metrics";

export interface KeywordOption {
  /** The scan this keyword opens (its newest). */
  id: string;
  keyword: string;
  avgRank: number | null;
}

const MAX_CHIPS = 4;

export function RankDot({ rank }: { rank: number | null }) {
  return <i className="size-2 shrink-0 rounded-full" style={{ background: rank === null ? "var(--border-strong)" : rankColors(rank).bg }} />;
}

/**
 * Every keyword scanned for this business, one click each.
 * A few show as chips; past that, the rest sit behind "+N".
 */
function KeywordSwitcher({ options, currentId, onPick, oneLine }: { options: KeywordOption[]; currentId: string; onPick?: (id: string) => void; oneLine: boolean }) {
  const chip = "inline-flex h-8 max-w-full shrink-0 items-center gap-2 rounded-full pr-2.5 pl-3 text-small font-medium whitespace-nowrap transition-colors";
  if (options.length === 1 || !onPick) {
    const only = options.find((o) => o.id === currentId) ?? options[0];
    return (
      <span className={`${chip} bg-chip`}>
        <span className="truncate">{only.keyword}</span>
      </span>
    );
  }
  const current = options.find((o) => o.id === currentId);
  // Keep the current keyword visible even when it would fall behind "+N".
  const head = oneLine || options.length <= MAX_CHIPS ? options : [...(current ? [current] : []), ...options.filter((o) => o.id !== currentId)].slice(0, MAX_CHIPS - 1);
  const rest = options.length - head.length;
  return (
    <div role="group" aria-label="Keyword" className={oneLine ? "scroll-none -mx-4 flex gap-1.5 overflow-x-auto px-4" : "flex flex-wrap gap-1.5"}>
      {head.map((o) => {
        const on = o.id === currentId;
        return (
          <button key={o.id} type="button" aria-pressed={on} onClick={() => !on && onPick(o.id)} className={`${chip} ${focusRing} ${on ? "bg-inverse text-inverse-fg" : "bg-chip hover:bg-selected"}`}>
            <span className="truncate">{o.keyword}</span>
            <span className="inline-flex items-center gap-1 font-mono text-caption">
              <RankDot rank={o.avgRank} />
              {rank1(o.avgRank)}
            </span>
          </button>
        );
      })}
      {rest > 0 && (
        <Popover
          panelClassName="w-[280px] max-w-[calc(100vw-32px)] p-1.5"
          trigger={(props) => (
            <button type="button" {...props} aria-label={`${rest} more keywords`} className={`${chip} bg-chip px-3 font-mono hover:bg-selected ${focusRing}`}>
              +{rest}
            </button>
          )}
        >
          {(close) => (
            <div role="listbox" aria-label="Keyword" className="scroll-quiet max-h-[320px] overflow-y-auto">
              {options.map((o) => {
                const on = o.id === currentId;
                return (
                  <button
                    key={o.id}
                    type="button"
                    role="option"
                    aria-selected={on}
                    onClick={() => {
                      if (!on) onPick(o.id);
                      close();
                    }}
                    className={`flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-left text-small font-medium transition-colors ${focusRing} ${on ? "bg-selected" : "hover:bg-hover"}`}
                  >
                    <span className="min-w-0 flex-1 truncate">{o.keyword}</span>
                    <span className="inline-flex items-center gap-1.5 font-mono text-caption">
                      <RankDot rank={o.avgRank} />
                      {rank1(o.avgRank)}
                    </span>
                    <Check weight="bold" className={`size-3.5 shrink-0 ${on ? "" : "invisible"}`} />
                  </button>
                );
              })}
            </div>
          )}
        </Popover>
      )}
    </div>
  );
}

export interface DateOption {
  id: string;
  createdAt: string;
  avgRank: number | null;
}

const dayFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
const yearFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "2-digit" });
const timeFmt = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" });

/**
 * Every run of this keyword, oldest to newest, one click each. Two runs on the
 * same day add the time; a run from another year adds the year.
 */
function DateStrip({ options, currentId, onPick }: { options: DateOption[]; currentId: string; onPick: (id: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    el?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [currentId]);
  const thisYear = new Date().getFullYear();
  const day = (iso: string) => {
    const d = new Date(iso);
    return (d.getFullYear() === thisYear ? dayFmt : yearFmt).format(d);
  };
  const counts = new Map<string, number>();
  for (const o of options) counts.set(day(o.createdAt), (counts.get(day(o.createdAt)) ?? 0) + 1);

  return (
    <div ref={ref} role="group" aria-label="Scan date" className="scroll-none -mx-5 flex gap-1 overflow-x-auto px-5 max-lg:-mx-4 max-lg:px-4">
      {options.map((o) => {
        const on = o.id === currentId;
        const label = day(o.createdAt);
        const withTime = (counts.get(label) ?? 0) > 1;
        return (
          <button
            key={o.id}
            type="button"
            aria-pressed={on}
            onClick={() => !on && onPick(o.id)}
            className={`flex h-12 shrink-0 flex-col items-center justify-center gap-1 rounded-[10px] px-2.5 transition-colors ${focusRing} ${on ? "bg-inverse text-inverse-fg" : "bg-chip hover:bg-selected"}`}
          >
            <span className="text-caption leading-none font-semibold whitespace-nowrap">
              {label}
              {withTime && <span className="font-mono font-normal"> {timeFmt.format(new Date(o.createdAt))}</span>}
            </span>
            <span className="inline-flex items-center gap-1 font-mono text-micro leading-none">
              <RankDot rank={o.avgRank} />
              {rank1(o.avgRank)}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** "Open" / "Closed" at scan time. The why sits in the tooltip. */
export function OpenChip({ open, className = "" }: { open: boolean | null; className?: string }) {
  if (open === null) return null;
  return (
    <Tooltip focusable width={236} content={`The business was ${open ? "open" : "closed"} when this scan ran. Google ranks a closed business lower, so compare scans taken in the same state.`}>
      <span className={`inline-flex h-6 items-center gap-1.5 rounded-full px-2 text-caption font-medium whitespace-nowrap ${open ? "bg-good-soft text-good" : "bg-warn-soft text-warn"} ${className}`}>
        <i className="size-1.5 rounded-full bg-current" />
        {open ? "Open" : "Closed"}
      </span>
    </Tooltip>
  );
}

interface SummaryCardProps {
  name: string;
  rating?: number;
  reviews?: number;
  demo?: boolean;
  keywords: KeywordOption[];
  currentKeywordId: string;
  onPickKeyword?: (id: string) => void;
  /** Every run of the current keyword, oldest first. Shown when there is more than one. */
  dates?: DateOption[];
  currentScanId?: string;
  onPickDate?: (id: string) => void;
  m: Metrics;
  prev?: Metrics | null;
  /** What the changes are measured against, e.g. "Nov 24". */
  since?: string;
  depth: number;
  /** A line of facts under the numbers (the shared page shows the scan date here). */
  meta?: React.ReactNode;
  /** A small fact beside the rating. */
  status?: React.ReactNode;
  actions?: React.ReactNode;
  /** Another scan is loading in: the numbers dim and pulse until it arrives. */
  loading?: boolean;
  /** Phones: dock to the bottom edge and collapse to the essentials. */
  sheet?: boolean;
  /** Leave room for the bar across the top of the map. */
  underBar?: boolean;
}

/**
 * The one card over the map: who, which keyword, the headline number, how the
 * points split. Every explanation is a tooltip.
 */
export function SummaryCard({ name, rating, reviews, demo = false, keywords, currentKeywordId, onPickKeyword, dates, currentScanId, onPickDate, m, prev, since, depth, meta, status, actions, loading = false, sheet = false, underBar = true }: SummaryCardProps) {
  const [open, setOpen] = useState(false);
  const dragFrom = useRef<number | null>(null);
  const full = !sheet || open;
  const specs = metricSpecs(m, prev, depth);

  const shell = sheet
    ? "absolute inset-x-0 bottom-0 z-20 flex max-h-[84%] flex-col rounded-t-card border-t border-border bg-surface shadow-float dark:border-border-strong"
    : `scroll-quiet absolute left-3 z-20 w-[348px] rounded-card border border-border bg-surface shadow-float dark:border-border-strong [@media(max-height:720px)]:overflow-y-auto ${underBar ? "top-[76px] max-h-[calc(100%-88px)]" : "top-3 max-h-[calc(100%-24px)]"}`;

  return (
    <section aria-label="Scan summary" aria-busy={loading} className={shell}>
      {sheet && (
        <button
          type="button"
          aria-expanded={open}
          aria-label={open ? "Show less" : "Show all numbers"}
          onClick={() => setOpen((o) => !o)}
          onTouchStart={(e) => (dragFrom.current = e.touches[0].clientY)}
          onTouchEnd={(e) => {
            const dy = e.changedTouches[0].clientY - (dragFrom.current ?? e.changedTouches[0].clientY);
            dragFrom.current = null;
            if (Math.abs(dy) < 24) return;
            e.preventDefault();
            setOpen(dy < 0);
          }}
          className="grid h-6 w-full shrink-0 touch-none place-items-center outline-none focus-visible:[&>i]:bg-fg"
        >
          <i className="h-1 w-9 rounded-full bg-border-strong" />
        </button>
      )}

      <div className={sheet ? "min-h-0 overflow-y-auto px-4 pb-4" : "p-5"}>
        <header className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <h1 className={`font-semibold tracking-[-.01em] ${sheet ? "truncate text-nav" : "line-clamp-2 text-title leading-snug"}`}>{name}</h1>
            {full && (rating != null || status) && (
              <div className="mt-1 flex items-center gap-1 font-mono text-small text-fg-muted">
                {rating != null && (
                  <>
                    <Star weight="fill" className="size-3.5 text-star" />
                    <span className="font-medium text-fg">{rating.toFixed(1)}</span>
                    {reviews != null && <span>({reviews.toLocaleString("en-US")})</span>}
                  </>
                )}
                {status && <span className="ml-1.5 font-sans">{status}</span>}
              </div>
            )}
          </div>
          {demo && <DemoBadge className="h-6 px-2 text-micro" />}
        </header>

        <div className={sheet ? "mt-2.5" : "mt-3.5"}>
          <KeywordSwitcher options={keywords} currentId={currentKeywordId} onPick={onPickKeyword} oneLine={sheet} />
        </div>

        {dates && dates.length > 1 && currentScanId && onPickDate && (
          <div className="mt-2">
            <DateStrip options={dates} currentId={currentScanId} onPick={onPickDate} />
          </div>
        )}

        <div className={`transition-opacity ${loading ? "animate-pulse opacity-40" : ""}`}>
        <div className={`flex items-center justify-between gap-4 ${sheet ? "mt-3" : "mt-5"}`}>
          <div className={full ? "" : "flex items-baseline gap-2"}>
            <div className="flex items-center gap-0.5 text-small font-medium text-fg-muted">
              {specs.avg.name}
              <InfoTip label={specs.avg.name}>{specs.avg.tip}</InfoTip>
            </div>
            <div className={`flex items-baseline gap-2 ${full ? "mt-0.5" : "order-first"}`}>
              <span className={`font-semibold tracking-[-.04em] tabular-nums ${full ? "text-[48px] leading-[1.05]" : "text-[30px] leading-9"}`}>{specs.avg.value}</span>
              <Delta value={specs.avg.delta} since={since} className={full ? "text-small" : ""} />
            </div>
          </div>
          {full ? <Donut m={m} size={sheet ? 84 : 92} /> : <BucketBar m={m} className="max-w-[150px] flex-1" />}
        </div>

        {full && <BucketLegend m={m} className="mt-4" />}
        </div>

        {full && (
          <>
            {meta && <div className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-small font-medium">{meta}</div>}
            {actions && <div className="mt-4 flex items-center gap-2">{actions}</div>}
          </>
        )}
      </div>
    </section>
  );
}
