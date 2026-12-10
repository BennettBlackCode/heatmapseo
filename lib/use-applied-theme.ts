"use client";

import { useSyncExternalStore } from "react";

/**
 * The theme actually on <html> right now (its data-theme). next-themes' resolvedTheme
 * changes a render before the provider writes the attribute, so code that reads CSS
 * variables on that change gets the old theme's colours. This changes after.
 */
function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "class", "style"] });
  return () => observer.disconnect();
}

export function useAppliedTheme(): string | undefined {
  return useSyncExternalStore(
    subscribe,
    () => document.documentElement.getAttribute("data-theme") ?? undefined,
    () => undefined,
  );
}
