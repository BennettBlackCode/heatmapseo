"use client";

/**
 * Scan storage.
 *
 * Two backends behind one small interface:
 *   - server: Cloudflare D1 through /api/geogrid/scans. Used whenever the
 *     deployment has a database (/api/geogrid/config says storage "d1").
 *   - browser: IndexedDB. The fallback for a self-host with no database.
 *
 * The UI never talks to a backend directly; it reads `scanStore` through the
 * hooks in lib/geogrid/hooks.ts.
 *
 * Server lists arrive "lite" (see Scan.lite): each scan carries only the
 * business's own rank per point. `ensureFull` fetches the rest when a screen
 * needs competitors and per-point lists.
 */
import { fromSummary, type ScanSummary } from "@/tools/geogrid/scan";
import type { Scan } from "@/tools/geogrid/types";
import { getConfig } from "./config";
import { demoScans } from "./demo";

export interface ScanStore {
  all(): Promise<Scan[]>;
  /** The whole scan, when `all()` only returned a lite one. */
  get(id: string): Promise<Scan | undefined>;
  put(scan: Scan): Promise<void>;
  remove(id: string): Promise<void>;
}

const isDemo = (id: string) => id.startsWith("demo-");

/**
 * A scan read back from storage while "running" was interrupted in this browser,
 * unless it is `queued`: then the server is still collecting it.
 */
const settled = (s: Scan): Scan => (s.status === "running" && !s.queued ? { ...s, status: "partial" } : s);

/* ── Browser backend ── */

// The pre-rename name, kept so scans already saved in this browser still open.
const DB = "openlocal";
const STORE = "scans";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(STORE, mode);
        const req = run(t.objectStore(STORE));
        t.oncomplete = () => {
          db.close();
          resolve(req.result);
        };
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
      }),
  );
}

const idbStore: ScanStore = {
  all: () => tx("readonly", (s) => s.getAll() as IDBRequest<Scan[]>),
  get: (id) => tx("readonly", (s) => s.get(id) as IDBRequest<Scan | undefined>),
  put: (scan) => tx("readwrite", (s) => s.put(scan)).then(() => undefined),
  remove: (id) => tx("readwrite", (s) => s.delete(id)).then(() => undefined),
};

/** Used when IndexedDB is blocked (private windows, some embeds). Lasts until reload. */
function memoryStore(): ScanStore {
  const m = new Map<string, Scan>();
  return {
    all: async () => [...m.values()],
    get: async (id) => m.get(id),
    put: async (scan) => void m.set(scan.id, scan),
    remove: async (id) => void m.delete(id),
  };
}

/* ── Server backend ── */

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/geogrid/scans${path}`, init);
  if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error || `Storage request failed (${res.status})`);
  return (await res.json()) as T;
}

/**
 * Writes to one scan go out one at a time, and only the newest waiting version
 * is sent. A running scan can ask to save often; this keeps saves in order (a
 * slow early write can never land on top of the final one) and collapses bursts.
 */
const writing = new Map<string, Promise<void>>();
const waiting = new Map<string, Scan>();

function putInOrder(scan: Scan): Promise<void> {
  waiting.set(scan.id, scan);
  const current = writing.get(scan.id);
  if (current) return current;
  const drain = (async () => {
    try {
      for (let next = waiting.get(scan.id); next; next = waiting.get(scan.id)) {
        waiting.delete(scan.id);
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { shareToken, lite, ...body } = next;
        await api(`/${encodeURIComponent(scan.id)}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      }
    } finally {
      writing.delete(scan.id);
    }
  })();
  writing.set(scan.id, drain);
  return drain;
}

const serverStore: ScanStore = {
  all: async () => (await api<{ scans: ScanSummary[] }>("")).scans.map(fromSummary),
  get: async (id) => {
    const { scan, shareToken } = await api<{ scan: Scan; shareToken: string | null }>(`/${encodeURIComponent(id)}`);
    return { ...scan, shareToken };
  },
  put: putInOrder,
  remove: async (id) => {
    waiting.delete(id);
    await api(`/${encodeURIComponent(id)}`, { method: "DELETE" });
  },
};

/* ── In-memory view that React subscribes to ── */

interface Snapshot {
  loaded: boolean;
  scans: Scan[];
  /** Set when a save didn't reach storage, so the UI can say so instead of losing work silently. */
  saveError: string | null;
}
const EMPTY: Snapshot = { loaded: false, scans: [], saveError: null };
let snapshot: Snapshot = EMPTY;
let backend: ScanStore = idbStore;
let saveError: string | null = null;
const byId = new Map<string, Scan>();
const listeners = new Set<() => void>();
let loading: Promise<void> | null = null;
const filling = new Map<string, Promise<Scan | undefined>>();

function publish() {
  snapshot = { loaded: true, scans: [...byId.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)), saveError };
  listeners.forEach((l) => l());
}

/** Browser scans that were uploaded to the server already (ids), so we never upload twice. */
const MIGRATED_KEY = "openlocal:geogrid-migrated";

/**
 * First visit after server storage is switched on: copy this browser's own
 * scans up. Sample scans are skipped (they are generated, not data), and the
 * IndexedDB copies are left in place as a backup.
 */
async function migrateBrowserScans(onServer: Set<string>): Promise<Scan[]> {
  let local: Scan[];
  try {
    local = await idbStore.all();
  } catch {
    return [];
  }
  let done: string[] = [];
  try {
    done = JSON.parse(localStorage.getItem(MIGRATED_KEY) ?? "[]") as string[];
  } catch {}
  const already = new Set(done);
  const uploaded: Scan[] = [];
  for (const scan of local) {
    if (isDemo(scan.id) || already.has(scan.id)) continue;
    if (!onServer.has(scan.id)) {
      const fixed: Scan = scan.status === "running" ? { ...scan, status: "partial" } : scan;
      try {
        await serverStore.put(fixed);
        uploaded.push(fixed);
      } catch {
        continue; // try again on the next load
      }
    }
    already.add(scan.id);
  }
  try {
    localStorage.setItem(MIGRATED_KEY, JSON.stringify([...already]));
  } catch {}
  return uploaded;
}

async function load() {
  const config = await getConfig();
  let stored: Scan[] = [];
  if (config.storage === "d1") {
    backend = serverStore;
    try {
      stored = await serverStore.all();
      stored.push(...(await migrateBrowserScans(new Set(stored.map((s) => s.id)))));
    } catch (e) {
      saveError = e instanceof Error ? e.message : "Couldn't load scans from the server";
    }
  } else {
    try {
      stored = (await idbStore.all()).filter((s) => !isDemo(s.id));
    } catch {
      backend = memoryStore();
    }
  }
  // Sample scans exist only in demo mode, and only in memory: never saved, never on the server.
  // Only for a workspace with no scans of its own: mixed in with real ones they read as real
  // (a Free workspace that upgrades is in demo mode until its own key is saved).
  if (config.provider === "mock" && !stored.length) stored.push(...demoScans());
  for (const s of stored) {
    if (!byId.has(s.id)) byId.set(s.id, settled(s));
  }
  publish();
}

async function persist(run: () => Promise<void>) {
  try {
    await run();
    if (saveError) {
      saveError = null;
      publish();
    }
  } catch (e) {
    saveError = e instanceof Error ? e.message : "Couldn't save";
    publish();
  }
}

export const scanStore = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    if (!loading) loading = load();
    return () => void listeners.delete(listener);
  },
  getSnapshot: () => snapshot,
  getServerSnapshot: (): Snapshot => EMPTY,
  /** Resolves once the first load (and any migration) has finished. */
  ready: () => (loading ??= load()),
  /** Update what the UI sees without writing to storage (used while a scan is filling in). */
  setLive(scan: Scan) {
    byId.set(scan.id, scan);
    publish();
  },
  async save(scan: Scan) {
    byId.set(scan.id, scan);
    publish();
    if (isDemo(scan.id) || scan.lite) return;
    await persist(() => backend.put(scan));
  },
  /** Store a brand-new scan, and throw when the server refuses it (the plan's scan allowance), so it never starts. */
  async create(scan: Scan) {
    if (isDemo(scan.id) || scan.lite) return this.save(scan);
    await backend.put(scan);
    byId.set(scan.id, scan);
    publish();
  },
  async remove(id: string) {
    byId.delete(id);
    publish();
    if (isDemo(id)) return;
    await persist(() => backend.remove(id));
  },
  /** Fetch the whole scan if we only hold its lite list entry. Safe to call repeatedly. */
  ensureFull(id: string): Promise<Scan | undefined> {
    const have = byId.get(id);
    if (!have?.lite) return Promise.resolve(have);
    let job = filling.get(id);
    if (!job) {
      job = backend
        .get(id)
        .then((full) => {
          // Don't replace a newer in-memory copy (e.g. the scan was resumed meanwhile).
          if (full && byId.get(id)?.lite) {
            byId.set(id, settled(full));
            publish();
          }
          return byId.get(id);
        })
        .catch(() => undefined)
        .finally(() => filling.delete(id));
      filling.set(id, job);
    }
    return job;
  },
  /**
   * Pick up what the server did on its own: new scheduled scans, and progress on
   * ones it is collecting. Other scans this browser holds in full are left alone.
   */
  async refresh() {
    if (backend !== serverStore || !snapshot.loaded) return;
    const fresh = await serverStore.all().catch(() => null);
    if (!fresh) return;
    let changed = false;
    for (const s of fresh) {
      const have = byId.get(s.id);
      if (have && !have.lite && !have.queued) continue;
      if (have && have.status === s.status && have.points.length === s.points.length) continue;
      byId.set(s.id, settled(s));
      changed = true;
    }
    if (changed) publish();
  },
  /** Fetch one scan again, in full (a scan the server is collecting, while it is on screen). */
  async reload(id: string) {
    if (backend !== serverStore || !byId.has(id)) return;
    const full = await serverStore.get(id).catch(() => undefined);
    if (!full || !byId.has(id)) return;
    byId.set(id, settled(full));
    publish();
  },
  /** Record a share token change made through the share endpoints. */
  setShareToken(id: string, shareToken: string | null) {
    const scan = byId.get(id);
    if (!scan) return;
    byId.set(id, { ...scan, shareToken });
    publish();
  },
  get: (id: string) => byId.get(id),
};
