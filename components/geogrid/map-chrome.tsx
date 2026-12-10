"use client";

import { CornersOut, Minus, Plus, UsersThree } from "@phosphor-icons/react";
import { focusRing } from "@/components/ui/controls";
import { gridBounds } from "@/tools/geogrid/grid";
import type { GridSpec } from "@/tools/geogrid/types";
import type { GridMapHandle } from "./grid-map";

const SCALE = "linear-gradient(90deg, var(--rank-s1) 0%, var(--rank-s2) 10.5%, var(--rank-s3) 21%, var(--rank-s4) 31.5%, var(--rank-s5) 47.5%, var(--rank-s6) 73.5%, var(--rank-s7) 100%)";
const TICKS: [string, number][] = [["1", 0], ["3", 10.5], ["5", 21], ["10", 47.5], ["20", 100]];

/** Colour key for the continuous scale. */
export function Legend({ depth, children, className = "" }: { depth: number; children?: React.ReactNode; className?: string }) {
  return (
    <div className={`rounded-[14px] border border-border bg-surface/92 px-3.5 py-2.5 shadow-float backdrop-blur-md ${className}`}>
      <div className="flex items-center gap-3">
        <div className="w-[150px]">
          <div className="h-1.5 rounded-full" style={{ background: SCALE }} />
          <div className="relative mt-1 h-3.5 font-mono text-[10.5px] text-fg-muted">
            {TICKS.map(([t, x]) => (
              <span key={t} className="absolute -translate-x-1/2 first:translate-x-0 last:-translate-x-full" style={{ left: `${x}%` }}>
                {t}
              </span>
            ))}
          </div>
        </div>
        <span className="flex items-center gap-1.5 self-start text-[10.5px] leading-[14px] whitespace-nowrap text-fg-muted">
          <i className="grid size-3.5 place-items-center rounded-full border border-border-strong bg-rank-none font-mono text-[9px] not-italic">–</i>
          not in top {depth}
        </span>
      </div>
      {children}
    </div>
  );
}

const ctl = `grid size-9 place-items-center text-fg-muted transition-colors hover:bg-hover hover:text-fg ${focusRing}`;

/** Zoom and re-fit, stacked on the map's top-right corner. */
export function MapControls({ handle, grid }: { handle: GridMapHandle | null; grid: GridSpec }) {
  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex flex-col overflow-hidden rounded-[12px] border border-border bg-surface shadow-float max-lg:hidden">
        <button type="button" aria-label="Zoom in" title="Zoom in" className={ctl} onClick={() => handle?.map.zoomIn()}>
          <Plus weight="bold" className="size-3.5" />
        </button>
        <button type="button" aria-label="Zoom out" title="Zoom out" className={`${ctl} border-t border-border`} onClick={() => handle?.map.zoomOut()}>
          <Minus weight="bold" className="size-3.5" />
        </button>
        <button type="button" aria-label="Fit the grid" title="Fit the grid" className={`${ctl} border-t border-border`} onClick={() => handle?.map.fitBounds(gridBounds(grid), { padding: 64, duration: 400 })}>
          <CornersOut weight="bold" className="size-3.5" />
        </button>
      </div>
    </div>
  );
}

/** Opens the competitor panel. Sits on the map's top-right corner. */
export function CompetitorsButton({ count, onClick }: { count: number; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={`inline-flex h-9 items-center gap-2 rounded-full border border-border bg-surface px-3 text-small font-medium shadow-float transition-colors hover:bg-hover dark:border-border-strong ${focusRing}`}>
      <UsersThree weight="fill" className="size-4" />
      Competitors
      {count > 0 && <span className="font-mono">{count}</span>}
    </button>
  );
}
