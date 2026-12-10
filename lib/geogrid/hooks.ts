"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { sameVariant } from "@/tools/geogrid/scan";
import type { ProviderId, Scan } from "@/tools/geogrid/types";
import { configNow, getConfig, type AppConfig } from "./config";
import { scanStore } from "./store";

/** Every stored scan, newest first. `loaded` is false until storage has answered. Server scans may be lite. */
export function useScans() {
  return useSyncExternalStore(scanStore.subscribe, scanStore.getSnapshot, scanStore.getServerSnapshot);
}

/** Deployment facts (provider, storage). Null until the server has answered. */
export function useConfig(): AppConfig | null {
  const [config, setConfig] = useState<AppConfig | null>(configNow);
  useEffect(() => {
    if (configNow()) return;
    let alive = true;
    void getConfig().then((c) => alive && setConfig(c));
    return () => {
      alive = false;
    };
  }, []);
  return config;
}

/** "mock" (demo data) or "dataforseo". Null until the server has answered. */
export const useProvider = (): ProviderId | null => useConfig()?.provider ?? null;

/** Scans of the same business + keyword, source and device, oldest first: the history a date picker walks. */
export function historyOf(scans: Scan[], scan: Scan) {
  return scans.filter((s) => s.business.id === scan.business.id && s.keyword === scan.keyword && sameVariant(s, scan)).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** The same keyword's scan from the same run on the other source (a "Both" run), if there is one. */
export function siblingOf(scans: Scan[], scan: Scan) {
  return scans.find((s) => s.id !== scan.id && s.runId === scan.runId && s.keyword === scan.keyword && s.business.id === scan.business.id && !sameVariant(s, scan));
}

/** Newest scan per keyword for one business. With `like`, a keyword's scans of the same source and device win. */
export function keywordsOf(scans: Scan[], businessId: string, like?: Scan) {
  const latest = new Map<string, Scan>();
  for (const s of scans) {
    if (s.business.id !== businessId) continue;
    const cur = latest.get(s.keyword);
    const fits = (x: Scan) => !like || sameVariant(x, like);
    if (!cur || (fits(s) && !fits(cur)) || (fits(s) === fits(cur) && s.createdAt > cur.createdAt)) latest.set(s.keyword, s);
  }
  return [...latest.values()].sort((a, b) => a.keyword.localeCompare(b.keyword));
}

export function useMediaQuery(query: string) {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(query);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}
