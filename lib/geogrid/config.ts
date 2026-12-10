"use client";

import type { ProviderId } from "@/tools/geogrid/types";

export interface AppConfig {
  /** "mock" = built-in demo data, "dataforseo" = real scans. */
  provider: ProviderId;
  autocomplete: boolean;
  /** Where scans are kept: the server database, or this browser. */
  storage: "d1" | "browser";
  /** Scans can repeat: the server has the schedules tables, a cron trigger runs them, and the plan includes them. */
  repeat: boolean;
  /** The server can run a scan itself (queued, cheaper), whether or not it repeats. */
  queue: boolean;
}

let request: Promise<AppConfig> | null = null;
let cached: AppConfig | null = null;

/** One request per page load, shared by the store and every hook. */
export function getConfig(): Promise<AppConfig> {
  request ??= fetch("/api/geogrid/config")
    .then((r) => {
      if (!r.ok) throw new Error(String(r.status));
      return r.json() as Promise<Partial<AppConfig>>;
    })
    .then((j): AppConfig => ({ provider: j.provider === "dataforseo" ? "dataforseo" : "mock", autocomplete: !!j.autocomplete, storage: j.storage === "d1" ? "d1" : "browser", repeat: !!j.repeat, queue: j.queue ?? !!j.repeat }))
    // Offline or blocked: behave like a plain browser-only install.
    .catch((): AppConfig => ({ provider: "mock", autocomplete: false, storage: "browser", repeat: false, queue: false }))
    .then((c) => (cached = c));
  return request;
}

export const configNow = () => cached;

/** Forget the answer, so the next screen asks again. Called when Settings changes what scans run on. */
export function invalidateConfig() {
  request = null;
  cached = null;
}
