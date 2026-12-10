"use client";

/**
 * Repeat rules, as the server keeps them (one per business + keyword). They
 * exist only with server storage: the Worker's cron trigger is what runs them.
 */
import { useSyncExternalStore } from "react";
import { repeatLabel } from "@/tools/geogrid/schedule";
import type { Business, Device, GridSpec, RepeatRule, Scan, ScanSchedule, ScanSource } from "@/tools/geogrid/types";
import { getConfig } from "./config";

const EMPTY: ScanSchedule[] = [];
let list: ScanSchedule[] = EMPTY;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

function publish(next: ScanSchedule[]) {
  list = next;
  listeners.forEach((l) => l());
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/geogrid/schedules${path}`, init);
  if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error || `Request failed (${res.status})`);
  return (await res.json()) as T;
}

async function load() {
  if (!(await getConfig()).repeat) return;
  try {
    publish((await api<{ schedules: ScanSchedule[] }>("")).schedules);
  } catch {
    // Offline or blocked: scans still show, just without their repeat line.
  }
}

const put = (s: ScanSchedule) => publish([s, ...list.filter((x) => x.id !== s.id)]);
const jsonBody = (body: unknown): RequestInit => ({ headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export const scheduleStore = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    loading ??= load();
    return () => void listeners.delete(listener);
  },
  getSnapshot: () => list,
  /** Ask the server again: a run moves a rule's next date on. */
  refresh: () => (loading ? load() : Promise.resolve()),
  getServerSnapshot: () => EMPTY,
  /** Make this business + keyword repeat. `scanId` is the run the user just started. */
  async create(args: { business: Business; keyword: string; grid: GridSpec; depth: number; zoom: number; rule: RepeatRule; scanId: string; sources?: ScanSource[]; device?: Device }) {
    put((await api<{ schedule: ScanSchedule }>("", { method: "POST", ...jsonBody(args) })).schedule);
  },
  /** Pause (false) or resume (true). */
  async setActive(id: string, active: boolean) {
    put((await api<{ schedule: ScanSchedule }>(`/${encodeURIComponent(id)}`, { method: "PATCH", ...jsonBody({ active }) })).schedule);
  },
  async remove(id: string) {
    await api(`/${encodeURIComponent(id)}`, { method: "DELETE" });
    publish(list.filter((s) => s.id !== id));
  },
};

export const useSchedules = () => useSyncExternalStore(scheduleStore.subscribe, scheduleStore.getSnapshot, scheduleStore.getServerSnapshot);

/** The repeat rule for a scan's business + keyword, if it has one. */
export const scheduleOf = (schedules: ScanSchedule[], scan: Scan) => schedules.find((s) => s.businessId === scan.business.id && s.keyword === scan.keyword);

const nextFmt = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric" });

/** "Every 2 weeks · next Tue, Dec 8", or "Every 2 weeks · paused". */
export const scheduleLine = (s: ScanSchedule) => `${repeatLabel(s.rule)} · ${s.active ? `next ${nextFmt.format(new Date(s.nextRunAt))}` : "paused"}`;
