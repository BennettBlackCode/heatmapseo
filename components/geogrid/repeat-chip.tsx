"use client";

import { useState } from "react";
import { Pause, Play, Repeat, Stop } from "@phosphor-icons/react";
import { focusRing } from "@/components/ui/controls";
import { Popover } from "@/components/ui/popover";
import { scheduleLine, scheduleStore } from "@/lib/geogrid/schedules";
import type { ScanSchedule } from "@/tools/geogrid/types";

const item = `flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-left text-small font-medium hover:bg-hover disabled:opacity-50 ${focusRing}`;

/** "Every 2 weeks · next Tue, Dec 8". Click it to pause, resume or stop the repeat. */
export function RepeatChip({ schedule }: { schedule: ScanSchedule }) {
  const [busy, setBusy] = useState(false);
  const [confirmStop, setConfirmStop] = useState(false);
  const act = async (fn: () => Promise<void>, close: () => void) => {
    setBusy(true);
    try {
      await fn();
      close();
    } catch {
      // Left open, unchanged: the click can simply be made again.
    } finally {
      setBusy(false);
    }
  };
  const Icon = schedule.active ? Repeat : Pause;

  return (
    <Popover
      side="top"
      panelClassName="w-[208px] p-1.5"
      trigger={(props) => (
        <button type="button" {...props} className={`inline-flex h-8 max-w-full items-center gap-2 rounded-full bg-chip px-3 text-small font-medium whitespace-nowrap transition-colors hover:bg-selected ${focusRing}`}>
          <Icon weight="bold" className="size-3.5 shrink-0" />
          <span className="truncate">{scheduleLine(schedule)}</span>
        </button>
      )}
    >
      {(close) => (
        <>
          <button type="button" className={item} disabled={busy} onClick={() => void act(() => scheduleStore.setActive(schedule.id, !schedule.active), close)}>
            {schedule.active ? <Pause weight="fill" className="size-4" /> : <Play weight="fill" className="size-4" />}
            {schedule.active ? "Pause" : "Resume"}
          </button>
          <button type="button" className={`${item} ${confirmStop ? "text-bad" : ""}`} disabled={busy} onBlur={() => setConfirmStop(false)} onClick={() => (confirmStop ? void act(() => scheduleStore.remove(schedule.id), close) : setConfirmStop(true))}>
            <Stop weight="fill" className="size-4" />
            {confirmStop ? "Click again to stop" : "Stop"}
          </button>
        </>
      )}
    </Popover>
  );
}

/** The same fact, icon only, for scan cards. */
export function RepeatMark({ schedule }: { schedule: ScanSchedule }) {
  const Icon = schedule.active ? Repeat : Pause;
  return (
    <span title={scheduleLine(schedule)} aria-label={scheduleLine(schedule)} role="img" className="grid h-[18px] w-6 place-items-center rounded-md bg-chip text-fg">
      <Icon weight="bold" className="size-3" />
    </span>
  );
}
