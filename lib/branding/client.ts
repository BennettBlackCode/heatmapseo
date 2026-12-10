"use client";

import { useEffect, useState } from "react";
import { EMPTY_BRANDING, type Branding } from "./types";

let cached: Promise<Branding> | null = null;

/** The saved branding, read once per page load from the Settings route (dashboard only: the route sits behind the site password). */
export function loadBranding(): Promise<Branding> {
  cached ??= fetch("/api/settings/branding")
    .then((r) => (r.ok ? (r.json() as Promise<{ branding: Branding }>) : null))
    .then((j) => j?.branding ?? EMPTY_BRANDING)
    .catch(() => EMPTY_BRANDING);
  return cached;
}

/** Forget the cached copy after a save. */
export const invalidateBranding = () => void (cached = null);

/** The saved branding in a dashboard screen. Null until it has loaded. */
export function useSavedBranding(): Branding | null {
  const [b, setB] = useState<Branding | null>(null);
  useEffect(() => {
    let alive = true;
    void loadBranding().then((v) => alive && setB(v));
    return () => {
      alive = false;
    };
  }, []);
  return b;
}

/** A data-URL logo as an image ready to draw on a canvas. Null if it can't be decoded. */
export function logoImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}
