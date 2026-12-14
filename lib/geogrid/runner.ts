"use client";

/**
 * Runs scans from the browser, one small batch of points per request (see the
 * limits note in app/api/geogrid/rank/route.ts). It lives outside React, so a
 * scan keeps going while you move between pages; a full reload stops it and
 * leaves the scan "partial", ready to resume.
 *
 * Repeats of a scan run on the server instead (lib/server/scheduler.ts). Both
 * build the scan with the same pieces from tools/geogrid/scan.ts: newScan,
 * scanOrder, mergeResults and finishScan.
 */
import { depthFor } from "@/tools/geogrid/grid";
import { DEFAULT_ZOOM, POINTS_PER_REQUEST } from "@/tools/geogrid/providers/provider";
import { failedResults, finishScan, mergeResults, newScan, scanOrder, withoutFailed } from "@/tools/geogrid/scan";
import { localTimeZone } from "@/tools/geogrid/schedule";
import type { Business, Device, GridSpec, PointRanking, ProviderId, Scan, ScanSource, Schedule } from "@/tools/geogrid/types";
import { getConfig } from "./config";
import { scheduleStore } from "./schedules";
import { scanStore } from "./store";

/**
 * Requests in flight at once. 20 × 5 points ≈ 100 DataForSEO calls at a time.
 * Benchmarked live (9×9, Nov 2026): 20 at once 66 s, 50 at once 31 s, 100 at once
 * 20 s, with no failures and no extra per-call latency (~12 s each). 100 at once is
 * ~500 calls/min, well under DataForSEO's ~2,000/min. The Workers 6-connection cap
 * is per request, so parallel requests scale it; browsers multiplex them over HTTP/2.
 */
const PARALLEL_BATCHES = 20;
/** While a scan runs, checkpoint it to storage this often. The final state is always saved. */
const SAVE_EVERY_MS = 6000;
const running = new Set<string>();

export const isRunning = (id: string) => running.has(id);

const shortId = () => (crypto.randomUUID?.() ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`).replace(/-/g, "").slice(0, 10);

export interface RunOptions {
  business: Business;
  keywords: string[];
  grid: GridSpec;
  depth: number;
  provider: ProviderId;
  schedule: Schedule;
  /** "queued": the server runs it at the lower price, page open or not. "live": this browser runs it now. */
  mode?: "live" | "queued";
  /** Google Maps, the 3-pack on Google Search, or both (one scan of each per keyword). Default Maps. */
  sources?: ScanSource[];
  device?: Device;
}

/**
 * Creates one scan per keyword and source, starts them in order, and returns them right away.
 *
 * Creates the scans and persists them before resolving, so navigating to the
 * results page can never lose a brand-new scan (even on a full page load).
 */
export async function startRun(opts: RunOptions): Promise<Scan[]> {
  const runId = shortId();
  const createdAt = new Date().toISOString();
  // The rule's date and time mean this device's zone; the server needs to be told which.
  const rule = typeof opts.schedule === "object" ? { ...opts.schedule, tz: localTimeZone() } : null;
  const sources: ScanSource[] = opts.sources?.length ? opts.sources : ["maps"];
  const device: Device = "mobile"; // every scan reads mobile results
  /** One repeat rule per keyword covers every source; its first run is the keyword's first scan. */
  const firstPerKeyword = (scans: Scan[]) => opts.keywords.map((k) => scans.find((s) => s.keyword === k)).filter((s): s is Scan => !!s);
  if (opts.mode === "queued") {
    const res = await fetch("/api/geogrid/scans", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ business: opts.business, keywords: opts.keywords, grid: opts.grid, depth: opts.depth, schedule: rule ?? opts.schedule, sources, device }),
    });
    const json = (await res.json().catch(() => ({}))) as { scans?: Scan[]; error?: string };
    if (!res.ok || !json.scans?.length) throw new Error(json.error || `Couldn't start the scan (${res.status})`);
    // Already stored on the server: show them here without writing them back.
    json.scans.forEach((s) => scanStore.setLive(s));
    if (rule) await Promise.all(firstPerKeyword(json.scans).map((s) => scheduleStore.create({ business: s.business, keyword: s.keyword, grid: s.grid, depth: s.depth, zoom: s.zoom, rule, scanId: s.id, sources, device }).catch((e) => console.warn("[schedule]", e))));
    return json.scans;
  }
  const scans = opts.keywords.flatMap((keyword) =>
    sources.map((source) => newScan({ id: shortId(), runId, business: opts.business, keyword, grid: opts.grid, depth: depthFor(source, opts.depth), zoom: DEFAULT_ZOOM, provider: opts.provider, source, device, schedule: rule ?? opts.schedule, createdAt })),
  );
  // Stored before anything is paid for: the server counts a new scan against the plan's allowance here, and may refuse it.
  for (const s of scans) await scanStore.create(s);
  scans.forEach((s) => running.add(s.id));
  // This scan is the first run. The server makes the later ones.
  if (rule && (await getConfig()).repeat) {
    await Promise.all(firstPerKeyword(scans).map((s) => scheduleStore.create({ business: s.business, keyword: s.keyword, grid: s.grid, depth: s.depth, zoom: s.zoom, rule, scanId: s.id, sources, device }).catch((e) => console.warn("[schedule]", e))));
  }
  void (async () => {
    for (const s of scans) await fill(s.id);
  })();
  return scans;
}

/** Fetch whatever a scan is still missing (after a reload, or to retry failed points). */
export function resumeScan(id: string) {
  const scan = scanStore.get(id);
  // A lite list entry has no per-point lists to build on; the results screen loads the full scan first.
  // A scan the server is still collecting is the server's to finish.
  if (!scan || scan.lite || scan.queued || running.has(id)) return;
  running.add(id);
  scanStore.setLive({ ...withoutFailed(scan), status: "running" });
  void fill(id);
}

/** Errors that won't fix themselves on a second try: no money, bad login, the spend cap. */
const FINAL = /balance|login|cap|limit|budget/i;
/** Automatic second tries for points that failed with a passing error (timeouts, network). */
const AUTO_RETRIES = 1;

async function fill(id: string, attempt = 0) {
  const start = scanStore.get(id);
  if (!start) return void running.delete(id);
  const todo = scanOrder(start);
  const batches: (typeof todo)[] = [];
  for (let i = 0; i < todo.length; i += POINTS_PER_REQUEST) batches.push(todo.slice(i, i + POINTS_PER_REQUEST));

  let next = 0;
  let lastSave = Date.now();
  const worker = async () => {
    while (next < batches.length) {
      const batch = batches[next++];
      let results: PointRanking[];
      try {
        const res = await fetch("/api/geogrid/rank", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ scanId: id, business: start.business, keyword: start.keyword, points: batch.map(({ i, lat, lng }) => ({ i, lat, lng })), depth: start.depth, zoom: start.zoom, source: start.source, device: start.device, at: start.createdAt }),
        });
        const json = (await res.json()) as { results?: PointRanking[]; error?: string };
        if (!res.ok || !json.results) throw new Error(json.error || `Request failed (${res.status})`);
        results = json.results;
      } catch (e) {
        results = failedResults(batch, e instanceof Error ? e.message : "Request failed");
      }
      const current = scanStore.get(id);
      if (!current) return; // deleted mid-run
      const merged = mergeResults(current, results);
      // Show every batch at once, but write to storage only every few seconds: a 21×21
      // scan is ~90 batches and should cost a handful of saves, not ninety.
      if (Date.now() - lastSave >= SAVE_EVERY_MS) {
        lastSave = Date.now();
        void scanStore.save(merged);
      } else scanStore.setLive(merged);
    }
  };
  // Demo data returns instantly, so run it two at a time to let the map visibly fill in.
  const parallel = start.provider === "mock" ? 4 : PARALLEL_BATCHES;
  await Promise.all(Array.from({ length: Math.min(parallel, batches.length) }, worker));

  const after = scanStore.get(id);
  const failed = after?.points.filter((p) => p.error) ?? [];
  if (after && failed.length && attempt < AUTO_RETRIES && !failed.some((p) => FINAL.test(p.error ?? ""))) {
    scanStore.setLive(withoutFailed(after));
    return fill(id, attempt + 1);
  }

  running.delete(id);
  const done = scanStore.get(id);
  if (done) await scanStore.save(finishScan(done));
}
