"use client";

import { useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

/** Where the top bar keeps a page's actions (components/shell.tsx). */
export const PAGE_ACTIONS_ID = "page-actions";

/** The `nav` breakpoint (app/globals.css): the top bar has room for actions from here up. */
const WIDE = "(min-width: 56.25rem)";

/** Looks again after mounting (the top bar and the page may mount together) and whenever the screen crosses the breakpoint. */
function subscribe(cb: () => void) {
  const id = requestAnimationFrame(cb);
  const mq = window.matchMedia(WIDE);
  mq.addEventListener("change", cb);
  return () => {
    cancelAnimationFrame(id);
    mq.removeEventListener("change", cb);
  };
}

/**
 * A page's actions. On wide screens they sit at the right of the top bar; on phones, and outside
 * the app frame (no top bar), they stay in the page as a right-aligned row.
 */
export function PageActions({ children, className = "" }: { children?: React.ReactNode; className?: string }) {
  // undefined while server-rendering; then the top bar's slot, or null when it is missing or too narrow.
  const target = useSyncExternalStore(
    subscribe,
    () => (window.matchMedia(WIDE).matches ? document.getElementById(PAGE_ACTIONS_ID) : null),
    () => undefined,
  );
  if (target === undefined) return null;
  if (target) return createPortal(children, target);
  return <div className={`mb-6 flex flex-wrap items-center justify-end gap-x-4 gap-y-3 empty:hidden ${className}`}>{children}</div>;
}
