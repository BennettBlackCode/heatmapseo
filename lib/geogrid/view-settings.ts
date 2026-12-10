"use client";

import { useSyncExternalStore } from "react";
import type { Palette } from "@/tools/geogrid/scale";

/** How the heatmap is drawn. A per-browser preference, not part of a scan. */
export interface ViewSettings {
  palette: Palette;
  glow: boolean;
}

// The pre-rename prefix, kept so saved view settings still load.
const KEY = "openlocal:geogrid-view";
const DEFAULTS: ViewSettings = { palette: "classic", glow: true };
let current: ViewSettings | null = null;
const listeners = new Set<() => void>();

function read(): ViewSettings {
  if (current) return current;
  // The display options were removed from the UI; everyone gets the default look.
  current = DEFAULTS;
  return current;
}

export function setViewSettings(patch: Partial<ViewSettings>) {
  current = { ...read(), ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {}
  listeners.forEach((l) => l());
}

export function useViewSettings(): ViewSettings {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => void listeners.delete(cb);
    },
    read,
    () => DEFAULTS,
  );
}
