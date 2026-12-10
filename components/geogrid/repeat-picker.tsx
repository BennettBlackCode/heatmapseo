"use client";

import { Minus, Plus } from "@phosphor-icons/react";
import { focusRing, SegmentedControl, Switch } from "@/components/ui/controls";
import { InfoTip } from "@/components/ui/tooltip";
import { defaultRule, nextRuns } from "@/tools/geogrid/schedule";
import type { RepeatRule, RepeatUnit } from "@/tools/geogrid/types";

const field = `h-9 rounded-[10px] border border-border-strong bg-surface px-2.5 text-small font-medium outline-none transition-colors focus:border-fg [color-scheme:light] dark:[color-scheme:dark]`;
const step = `grid size-8 shrink-0 place-items-center rounded-full border border-border-strong transition-colors hover:bg-hover disabled:opacity-40 ${focusRing}`;
const dayFmt = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric" });

/**
 * "Repeat" switch. When on: Every [n] [days|weeks|months], starting [date] at [time],
 * with the next few run dates underneath so the rule is easy to check.
 */
export function RepeatPicker({ value: rule, onChange, available = true }: { value: RepeatRule | null; onChange: (r: RepeatRule | null) => void; available?: boolean }) {
  const value = available ? rule : null;
  const set = (p: Partial<RepeatRule>) => value && onChange({ ...value, ...p });
  const plural = (u: RepeatUnit) => (value && value.every === 1 ? u : `${u}s`);
  const upcoming = value ? nextRuns(value, 3) : [];

  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-0.5 text-small font-medium">
          Repeat
          <InfoTip label="repeating scans">
            {available
              ? "This scan runs now. Later runs happen on the server at the time you set, even with this page closed, and their results arrive a few minutes after. They use DataForSEO's queued mode, which costs less than a third of a scan you start by hand."
              : "Repeats run on the server, so they need server storage: a D1 database with its migrations applied."}
          </InfoTip>
        </div>
        <Switch label="Repeat this scan" checked={!!value} disabled={!available} onChange={(on) => onChange(on ? defaultRule() : null)} />
      </div>
      {value && (
        <div className="mt-3 space-y-2.5 rounded-[14px] bg-surface-2 p-3">
          <div className="flex items-center gap-2">
            <span className="w-[58px] shrink-0 text-small font-medium">Every</span>
            <button type="button" aria-label="Less often" className={step} disabled={value.every <= 1} onClick={() => set({ every: value.every - 1 })}>
              <Minus weight="bold" className="size-3" />
            </button>
            <span className="w-6 text-center font-mono text-nav font-semibold tabular-nums">{value.every}</span>
            <button type="button" aria-label="More often" className={step} disabled={value.every >= 12} onClick={() => set({ every: value.every + 1 })}>
              <Plus weight="bold" className="size-3" />
            </button>
            <SegmentedControl
              size="sm"
              className="ml-auto"
              label="Repeat unit"
              value={value.unit}
              onChange={(unit) => set({ unit })}
              options={(["day", "week", "month"] as const).map((u) => ({ value: u, label: plural(u) }))}
            />
          </div>
          <div className="flex items-center gap-2">
            <span className="w-[58px] shrink-0 text-small font-medium">Starting</span>
            <input type="date" aria-label="First run date" className={`${field} min-w-0 flex-1`} value={value.start} min={new Date().toISOString().slice(0, 10)} onChange={(e) => e.target.value && set({ start: e.target.value })} />
            <input type="time" aria-label="Run time" className={`${field} w-[128px]`} value={value.time} step={900} onChange={(e) => e.target.value && set({ time: e.target.value })} />
          </div>
          {upcoming.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-0.5" aria-label="Next runs">
              {upcoming.map((d) => (
                <span key={+d} className="rounded-full bg-chip px-2.5 py-1 text-caption font-medium">
                  {dayFmt.format(d)}
                </span>
              ))}
              <span className="px-1 py-1 text-caption font-medium">…</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
