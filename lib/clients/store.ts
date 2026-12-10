"use client";

/**
 * Client storage, the same two-backend idea as the scan and audit stores:
 *   - server: Cloudflare D1 through /api/clients, when the deployment has the
 *     clients table (migration 0006)
 *   - browser: localStorage, the fallback for a self-host with no database
 *
 * Every screen reads clients through `useClients`, so the list, the client
 * page and the business pickers all see an add or a remove at once.
 */
import { useSyncExternalStore } from "react";
import type { Business } from "@/tools/geogrid/types";
import { byName, cleanBusiness, MAX_LABEL, MAX_NOTE, type Client } from "./types";

// Storage keys keep the pre-rename "openlocal" prefix so saved data still opens.
const LOCAL_KEY = "openlocal:clients";

interface Snapshot {
  loaded: boolean;
  /** By name. */
  clients: Client[];
  storage: "d1" | "browser";
}
const EMPTY: Snapshot = { loaded: false, clients: [], storage: "browser" };
let snapshot: Snapshot = EMPTY;
let storage: Snapshot["storage"] = "browser";
const byId = new Map<string, Client>();
const listeners = new Set<() => void>();
let loading: Promise<void> | null = null;

function publish() {
  snapshot = { loaded: true, clients: [...byId.values()].sort(byName), storage };
  listeners.forEach((l) => l());
}

function readLocal(): Client[] {
  try {
    const list = JSON.parse(localStorage.getItem(LOCAL_KEY) ?? "[]") as unknown[];
    if (!Array.isArray(list)) return [];
    return list.flatMap((c) => {
      const row = c as Partial<Client>;
      const business = cleanBusiness(row.business);
      return business && typeof row.createdAt === "string" ? [{ id: business.id, business, label: row.label ?? null, note: row.note ?? null, createdAt: row.createdAt, updatedAt: row.updatedAt ?? row.createdAt }] : [];
    });
  } catch {
    return [];
  }
}

function writeLocal() {
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify([...byId.values()]));
  } catch {}
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/clients${path}`, init);
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
  return body;
}
const jsonBody = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

async function load() {
  try {
    const res = await fetch("/api/clients");
    if (res.ok) {
      storage = "d1";
      for (const c of ((await res.json()) as { clients: Client[] }).clients) byId.set(c.id, c);
    }
  } catch {}
  if (storage === "browser") readLocal().forEach((c) => byId.set(c.id, c));
  publish();
}

const trim = (v: string | null | undefined, max: number) => (v == null ? v : v.trim().slice(0, max) || null);

export const clientStore = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    loading ??= load();
    return () => void listeners.delete(listener);
  },
  getSnapshot: () => snapshot,
  getServerSnapshot: (): Snapshot => EMPTY,
  ready: () => (loading ??= load()),
  get: (id: string) => byId.get(id),

  /** Add a business as a client (or refresh one that already is). */
  async add(business: Business, extra: { label?: string | null; note?: string | null } = {}): Promise<Client> {
    await clientStore.ready();
    if (storage === "d1") {
      const { client } = await api<{ client: Client }>("", jsonBody("POST", { business, ...extra }));
      byId.set(client.id, client);
    } else {
      const clean = cleanBusiness(business);
      if (!clean) throw new Error("That business can't be saved.");
      const now = new Date().toISOString();
      const have = byId.get(clean.id);
      byId.set(clean.id, { id: clean.id, business: clean, label: trim(extra.label, MAX_LABEL) ?? have?.label ?? null, note: trim(extra.note, MAX_NOTE) ?? have?.note ?? null, createdAt: have?.createdAt ?? now, updatedAt: now });
      writeLocal();
    }
    publish();
    return byId.get(business.id)!;
  },

  /** Change the label or note. null (or "") clears one. */
  async update(id: string, patch: { label?: string | null; note?: string | null }) {
    const have = byId.get(id);
    if (!have) return;
    if (storage === "d1") {
      const { client } = await api<{ client: Client }>(`/${encodeURIComponent(id)}`, jsonBody("PATCH", patch));
      byId.set(id, client);
    } else {
      byId.set(id, { ...have, label: patch.label === undefined ? have.label : trim(patch.label, MAX_LABEL) ?? null, note: patch.note === undefined ? have.note : trim(patch.note, MAX_NOTE) ?? null, updatedAt: new Date().toISOString() });
      writeLocal();
    }
    publish();
  },

  /** Stop treating a business as a client. Its scans, audits and checks stay. */
  async remove(id: string) {
    if (storage === "d1") await api(`/${encodeURIComponent(id)}`, { method: "DELETE" });
    byId.delete(id);
    if (storage === "browser") writeLocal();
    publish();
  },
};

/** Every client, by name. `loaded` is false until storage has answered. */
export function useClients() {
  return useSyncExternalStore(clientStore.subscribe, clientStore.getSnapshot, clientStore.getServerSnapshot);
}

/**
 * The business a setup page was opened for (`?business=<id>`): the client's
 * snapshot. `undefined` while clients load, `null` when there is no such client.
 */
export function useClientBusiness(id: string | undefined): Business | null | undefined {
  const { loaded, clients } = useClients();
  if (!id) return null;
  if (!loaded) return undefined;
  return clients.find((c) => c.id === id)?.business ?? null;
}
