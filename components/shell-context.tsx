"use client";

import { createContext, useContext, useEffect, useSyncExternalStore } from "react";

/**
 * What the app frame (sidebar + top bar) shares with the pages inside it.
 * `demo` is true when the top bar already shows the Demo badge, so pages don't repeat it.
 */
export const ShellContext = createContext<{ demo: boolean } | null>(null);
export const useShell = () => useContext(ShellContext);

/* The last part of the top bar's breadcrumb (a client's name, "New audit"): set by the page that knows it. */
let leaf: string | null = null;
const listeners = new Set<() => void>();
const setLeaf = (v: string | null) => {
  if (leaf === v) return;
  leaf = v;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const useCrumbLeaf = () => useSyncExternalStore(subscribe, () => leaf, () => null);

/** Names the page in the top bar's breadcrumb. Renders nothing. */
export function PageCrumb({ page }: { page?: string }) {
  useEffect(() => {
    setLeaf(page ?? null);
    return () => setLeaf(null);
  }, [page]);
  return null;
}
