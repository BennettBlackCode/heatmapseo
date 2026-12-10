"use client";

/**
 * Audit storage, the same two-backend idea as the scan store:
 *   - server: Cloudflare D1 through /api/gbp-audit/audits, whenever the
 *     deployment has the gbp_audits table. Audits are saved by the run route.
 *   - browser: localStorage, the fallback for a self-host with no database.
 *     An audit is a few kilobytes, so the newest 60 fit comfortably.
 *
 * Lists hold summaries; `get` loads the whole audit when a page needs it.
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import { getConfig } from "@/lib/geogrid/config";
import { toSummary } from "@/tools/gbp-audit/report";
import { isAuditLike, type Audit, type AuditSummary } from "@/tools/gbp-audit/types";
import { demoAudits } from "./demo";

// Storage keys keep the pre-rename "openlocal" prefix so saved data still opens.
const LOCAL_KEY = "openlocal:gbp-audits";
const LOCAL_MAX = 60;
const isDemo = (id: string) => id.startsWith("demo-");

interface Snapshot {
  loaded: boolean;
  /** Newest first. */
  audits: AuditSummary[];
  storage: "d1" | "browser";
}
const EMPTY: Snapshot = { loaded: false, audits: [], storage: "browser" };
let snapshot: Snapshot = EMPTY;
let storage: Snapshot["storage"] = "browser";
const summaries = new Map<string, AuditSummary>();
const full = new Map<string, Audit>();
const listeners = new Set<() => void>();
let loading: Promise<void> | null = null;

function publish() {
  snapshot = { loaded: true, audits: [...summaries.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)), storage };
  listeners.forEach((l) => l());
}

function readLocal(): Audit[] {
  try {
    const list = JSON.parse(localStorage.getItem(LOCAL_KEY) ?? "[]") as unknown[];
    return Array.isArray(list) ? list.filter(isAuditLike) : [];
  } catch {
    return [];
  }
}

function writeLocal() {
  try {
    const mine = [...full.values()].filter((a) => !isDemo(a.id)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, LOCAL_MAX);
    localStorage.setItem(LOCAL_KEY, JSON.stringify(mine));
  } catch {}
}

function hold(audit: Audit) {
  full.set(audit.id, audit);
  summaries.set(audit.id, toSummary(audit));
}

async function load() {
  const config = await getConfig();
  try {
    const res = await fetch("/api/gbp-audit/audits");
    if (res.ok) {
      storage = "d1";
      for (const s of ((await res.json()) as { audits: AuditSummary[] }).audits) summaries.set(s.id, s);
    }
  } catch {}
  if (storage === "browser") readLocal().forEach(hold);
  // Sample audits exist only in demo mode, and only in memory: never saved, never on the server.
  if (config.provider === "mock") demoAudits().forEach(hold);
  publish();
}

export const auditStore = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    if (!loading) loading = load();
    return () => void listeners.delete(listener);
  },
  getSnapshot: () => snapshot,
  getServerSnapshot: (): Snapshot => EMPTY,
  ready: () => (loading ??= load()),

  /** The whole audit. Undefined when it doesn't exist (or was deleted). */
  async get(id: string): Promise<Audit | undefined> {
    if (!id) return undefined;
    await auditStore.ready();
    const have = full.get(id);
    if (have || storage !== "d1" || isDemo(id)) return have;
    try {
      const res = await fetch(`/api/gbp-audit/audits/${encodeURIComponent(id)}`);
      if (!res.ok) return undefined;
      const { audit, shareToken } = (await res.json()) as { audit: Audit; shareToken: string | null };
      if (!isAuditLike(audit)) return undefined;
      full.set(id, { ...audit, shareToken });
      return full.get(id);
    } catch {
      return undefined;
    }
  },

  /** A finished audit from the run route. `stored` says the server already kept it. */
  async add(audit: Audit, stored: boolean) {
    await auditStore.ready();
    hold(audit);
    if (!stored) {
      storage = "browser";
      writeLocal();
    }
    publish();
  },

  async remove(id: string) {
    summaries.delete(id);
    full.delete(id);
    publish();
    if (isDemo(id)) return;
    if (storage === "d1") await fetch(`/api/gbp-audit/audits/${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => undefined);
    else writeLocal();
  },

  setShareToken(id: string, shareToken: string | null) {
    const audit = full.get(id);
    if (!audit) return;
    full.set(id, { ...audit, shareToken });
    listeners.forEach((l) => l());
  },
};

/** Every stored audit as a summary, newest first. `loaded` is false until storage has answered. */
export function useAudits() {
  return useSyncExternalStore(auditStore.subscribe, auditStore.getSnapshot, auditStore.getServerSnapshot);
}

/** One whole audit. `undefined` while loading, `null` when there is no such audit. */
export function useAudit(id: string): Audit | null | undefined {
  const [state, setState] = useState<{ id: string; audit: Audit | null } | null>(null);
  useEffect(() => {
    let alive = true;
    const read = () => void auditStore.get(id).then((audit) => alive && setState({ id, audit: audit ?? null }));
    read();
    // Share-token changes and deletes arrive through the store.
    const off = auditStore.subscribe(read);
    return () => {
      alive = false;
      off();
    };
  }, [id]);
  return state?.id === id ? state.audit : undefined;
}

/** Audits of the same business, oldest first: the history a date picker walks. */
export const historyOf = (audits: AuditSummary[], businessId: string) => audits.filter((a) => a.business.id === businessId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
