/**
 * The continuous rank colour scale. The colours themselves live in
 * app/globals.css as --rank-s1 … --rank-s8 (light, dark and the "brand"
 * palette); this only says which two stops a rank sits between. The result is
 * plain CSS, so pins follow the theme and palette with no JavaScript.
 */
const STOPS = [1, 3, 5, 7, 10, 15, 20, 50];

export function rankColors(rank: number): { bg: string; fg: string } {
  const r = Math.max(1, rank);
  let k = STOPS.length - 2;
  for (let s = 0; s < STOPS.length - 1; s++) {
    if (r <= STOPS[s + 1]) {
      k = s;
      break;
    }
  }
  const t = Math.min(1, (r - STOPS[k]) / (STOPS[k + 1] - STOPS[k]));
  const near = t < 0.5 ? k + 1 : k + 2;
  if (t <= 0) return { bg: `var(--rank-s${k + 1})`, fg: `var(--rank-s${k + 1}-fg)` };
  if (t >= 1) return { bg: `var(--rank-s${k + 2})`, fg: `var(--rank-s${k + 2}-fg)` };
  return { bg: `color-mix(in oklab, var(--rank-s${k + 2}) ${Math.round(t * 100)}%, var(--rank-s${k + 1}))`, fg: `var(--rank-s${near}-fg)` };
}

export type Palette = "classic" | "brand";

export interface PinDatum {
  kind: "rank" | "none" | "pending" | "error" | "delta" | "dot" | "off";
  label: string;
  bg?: string;
  fg?: string;
  first?: boolean;
  title?: string;
}

/** `undefined` = not back yet, `null` = searched and not found. */
export function rankPin(rank: number | null | undefined): PinDatum {
  if (rank === undefined) return { kind: "pending", label: "", title: "Waiting for this point" };
  if (rank === null) return { kind: "none", label: "–", title: "Not found" };
  return { kind: "rank", label: String(rank), ...rankColors(rank), first: rank === 1, title: `Rank ${rank}` };
}

/** Rank change between two scans at one point. Positive = moved up. */
export function deltaPin(before: number | null | undefined, after: number | null | undefined, notFoundAs: number): PinDatum {
  if (before === undefined || after === undefined) return { kind: "off", label: "", title: "No data at this point in one of the scans" };
  const d = (before ?? notFoundAs) - (after ?? notFoundAs);
  const was = before === null ? "not found" : `#${before}`;
  const now = after === null ? "not found" : `#${after}`;
  if (d === 0) return { kind: "delta", label: "=", bg: "var(--chip)", fg: "var(--fg-subtle)", title: `No change (${now})` };
  const up = d > 0;
  const label = before === null ? "new" : after === null ? "lost" : `${up ? "↑" : "↓"}${Math.abs(d)}`;
  // Big moves are solid, small ones a quiet tint, so the eye lands on what matters.
  const big = Math.abs(d) >= 3 || before === null || after === null;
  const tone = up ? "--good" : "--bad";
  return {
    kind: "delta",
    label,
    bg: big ? `var(${tone})` : `color-mix(in oklab, var(${tone}) 24%, var(--surface))`,
    fg: big ? (up ? "var(--rank-s1-fg)" : "var(--rank-s7-fg)") : `var(${tone})`,
    title: `${was} → ${now}`,
  };
}
