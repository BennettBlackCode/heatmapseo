/**
 * The heatmap image of a scan: the business's rank at every grid point, drawn as the app's pins on a plain
 * map-coloured ground, with a header (business, keyword, date, grid) and a footer (average rank, top-3 share,
 * found share and the colour key). lib/server/heatmap-png.ts renders it to PNG for share links, the API and
 * MCP clients.
 *
 * This file only lays it out. `heatmapLayout` is the plain numbers, tested on their own, and `heatmapTree`
 * turns them into the element tree satori draws (no JSX, so Node can run the tests). No Next.js or server imports.
 */
import { createElement, type CSSProperties, type ReactElement, type ReactNode } from "react";
import { activePoints, fmtNum, ranksOf, scanMetrics } from "./grid";
import { DEVICE_LABEL, deviceOf, SOURCE_LABEL, sourceOf } from "./scan";
import type { Scan } from "./types";

/** Bump when the picture changes, so images cached under the old look are drawn again. */
export const HEATMAP_RENDER_VERSION = 1;

export const IMAGE_WIDTH = 1200;
const HEAD = 168;
const MAP = 960;
const FOOT = 152;
export const IMAGE_HEIGHT = HEAD + MAP + FOOT;
/** Room between the outermost pins and the edge of the map. */
const MAP_PAD = 40;

/**
 * The rank scale of the app's pins (app/globals.css, --rank-s1 … --rank-s8 in the light theme): stops at
 * ranks 1, 3, 5, 7, 10, 15, 20 and 50, and a rank between two stops mixes them in OKLab, as the CSS does.
 */
export const RANK_SCALE: readonly { rank: number; bg: string; fg: string }[] = [
  { rank: 1, bg: "#0d9353", fg: "#ffffff" },
  { rank: 3, bg: "#4fb548", fg: "#06270d" },
  { rank: 5, bg: "#b5cc3c", fg: "#1f2a04" },
  { rank: 7, bg: "#f0c22e", fg: "#3a2a00" },
  { rank: 10, bg: "#f39130", fg: "#3b1a00" },
  { rank: 15, bg: "#e85a3a", fg: "#ffffff" },
  { rank: 20, bg: "#d2333f", fg: "#ffffff" },
  { rank: 50, bg: "#8f1f33", fg: "#ffffff" },
];

/** The light theme's ink and lines (app/globals.css). */
const INK = { strong: "#232323", fg: "#3d3d3d", muted: "#5c5c5c", subtle: "#7f7f7f", border: "rgba(61,61,61,0.13)", borderStrong: "#d1d5db", line: "rgba(61,61,61,0.07)", land: "#f3f2ee", bad: "#d2333f", none: "#5e5e58", warnBg: "#fdf3d8", warn: "#9a6400" };

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGamma = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

function oklab(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => toLinear(c / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

function fromOklab([L, a, b]: [number, number, number]): string {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  return `#${rgb.map((c) => Math.round(Math.min(1, Math.max(0, toGamma(c))) * 255).toString(16).padStart(2, "0")).join("")}`;
}

/** `a` and `b` mixed in OKLab, `t` of the way to `b`: CSS color-mix(in oklab, b t%, a). */
export function mixOklab(a: string, b: string, t: number): string {
  const x = oklab(a);
  const y = oklab(b);
  return fromOklab([x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t]);
}

/** A rank's pin colours as hex, matching rankColors in tools/geogrid/scale.ts. */
export function pinColors(rank: number): { bg: string; fg: string } {
  const r = Math.max(1, rank);
  const k = Math.max(0, RANK_SCALE.findIndex((s, n) => n < RANK_SCALE.length - 1 && r <= RANK_SCALE[n + 1].rank));
  const lo = RANK_SCALE[k];
  const hi = RANK_SCALE[k + 1];
  const t = Math.min(1, (r - lo.rank) / (hi.rank - lo.rank));
  if (t <= 0) return { bg: lo.bg, fg: lo.fg };
  if (t >= 1) return { bg: hi.bg, fg: hi.fg };
  return { bg: mixOklab(lo.bg, hi.bg, t), fg: t < 0.5 ? lo.fg : hi.fg };
}

export interface ImagePin {
  /** Lattice index (row * size + col). */
  i: number;
  x: number;
  y: number;
  /** Diameter, px. */
  d: number;
  /** rank: found; none: searched and not found (a dash); error: the point failed; pending: not back yet. */
  kind: "rank" | "none" | "error" | "pending";
  label: string;
  bg: string;
  fg: string;
  /** #1 gets a second ring in its own colour, as in the app. */
  first: boolean;
  /** The grid's centre point: the business's own location. */
  center: boolean;
}

export interface HeatmapLayout {
  width: number;
  height: number;
  pins: ImagePin[];
  shape: "square" | "circle";
  /** Points across. */
  size: number;
  /** Pixels between neighbouring points. */
  step: number;
  title: string;
  keyword: string;
  /** "Dec 14, 2026", "9×9 grid", "1 mi apart", "Google Maps", "Mobile" */
  details: string[];
  /** Still collecting: how many points are in. */
  progress: { done: number; total: number } | null;
  demo: boolean;
  stats: { label: string; value: string }[];
  /** A scale bar one grid step long. */
  scale: { px: number; label: string };
}

const pct = (v: number) => `${Math.round(v * 100)}%`;
const dateOf = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** Where everything goes, as plain numbers and strings. */
export function heatmapLayout(scan: Scan): HeatmapLayout {
  const { grid } = scan;
  const half = (grid.size - 1) / 2;
  const step = (MAP - 2 * MAP_PAD) / grid.size;
  const d = Math.min(76, Math.round(step * 0.78));
  const cx = IMAGE_WIDTH / 2;
  const cy = HEAD + MAP / 2;
  const ranks = ranksOf(scan, scan.targetIdx);
  const failed = new Set(scan.points.filter((p) => p.error).map((p) => p.i));
  const pins: ImagePin[] = activePoints(grid).map((p) => {
    const at = { i: p.i, x: cx + (p.col - half) * step, y: cy + (p.row - half) * step, d, first: false, center: p.col === half && p.row === half };
    if (failed.has(p.i)) return { ...at, kind: "error", label: "!", bg: "#ffffff", fg: INK.bad };
    if (!ranks.has(p.i)) return { ...at, kind: "pending", label: "", bg: INK.subtle, fg: INK.subtle };
    const rank = ranks.get(p.i) ?? null;
    if (rank === null) return { ...at, kind: "none", label: "–", bg: "#ffffff", fg: INK.none };
    return { ...at, kind: "rank", label: String(rank), ...pinColors(rank), first: rank === 1 };
  });
  const m = scanMetrics(scan);
  const running = scan.status === "running";
  return {
    width: IMAGE_WIDTH,
    height: IMAGE_HEIGHT,
    pins,
    shape: grid.shape,
    size: grid.size,
    step,
    title: scan.business.name,
    keyword: scan.keyword,
    details: [dateOf(scan.createdAt), `${grid.size}×${grid.size} ${grid.shape === "circle" ? "circle" : "grid"}`, `${fmtNum(grid.spacing, 2)} ${grid.unit} apart`, SOURCE_LABEL[sourceOf(scan)], DEVICE_LABEL[deviceOf(scan)]],
    progress: running ? { done: scan.points.length, total: scan.total } : null,
    demo: scan.provider === "mock",
    stats: [
      { label: "Average rank", value: m.n && m.avgRank !== null ? m.avgRank.toFixed(1) : "–" },
      { label: "In the top 3", value: m.n ? pct(m.solv) : "–" },
      { label: "Found", value: m.n ? pct(m.foundPct) : "–" },
    ],
    scale: { px: step, label: `${fmtNum(grid.spacing, 2)} ${grid.unit}` },
  };
}

/** What the image carries of the workspace's white label (Settings → Whitelabel). */
export interface ImageBrand {
  /** The agency's name, shown when there is no logo. */
  name: string | null;
  /** A data URL. Only PNG, JPEG and SVG can be drawn; any other logo is left out and the name shown. */
  logo: string | null;
  /** "#rrggbb": a band across the top. */
  color: string | null;
  footer: string | null;
  /** "Made with HeatmapSEO" in the footer: on the hosted app, unless the link is white-labelled. */
  credit: boolean;
}

export const PLAIN_BRAND: ImageBrand = { name: null, logo: null, color: null, footer: null, credit: false };

const DRAWABLE_LOGO = /^data:image\/(?:png|jpeg|svg\+xml);base64,/;

type Style = CSSProperties & Record<string, unknown>;
const box = (style: Style, ...children: ReactNode[]): ReactElement => createElement("div", { style: { display: "flex", ...style } }, ...children);

const STORE_ICON = "M232 96a7.9 7.9 0 0 0-.3-2.2l-14.3-50.2A16.1 16.1 0 0 0 202 32H54a16.1 16.1 0 0 0-15.4 11.6L24.3 93.8A7.9 7.9 0 0 0 24 96v16a40 40 0 0 0 16 32v72a8 8 0 0 0 8 8h160a8 8 0 0 0 8-8v-72a40 40 0 0 0 16-32Zm-32 112H56v-57.3a40 40 0 0 0 40-12.3 40 40 0 0 0 64 0 40 40 0 0 0 40 12.3Z";

function pin(p: ImagePin): ReactElement {
  if (p.kind === "pending") {
    const s = Math.max(7, Math.round(p.d * 0.26));
    return box({ position: "absolute", left: p.x - s / 2, top: p.y - s / 2, width: s, height: s, borderRadius: s, background: p.bg, border: "2px solid #ffffff" });
  }
  // Found pins are plain discs (a white ring on each costs about 60 KB at 21×21); #1 keeps it, inside its second ring.
  const ring = p.kind === "rank" ? (p.first ? "#ffffff" : p.bg) : p.kind === "error" ? INK.bad : INK.borderStrong;
  const size = p.label.length >= 3 ? 0.33 : 0.41;
  const disc = box(
    { position: "absolute", left: p.x - p.d / 2, top: p.y - p.d / 2, width: p.d, height: p.d, borderRadius: p.d, background: p.bg, color: p.fg, border: `2px solid ${ring}`, alignItems: "center", justifyContent: "center", fontSize: Math.round(p.d * size), fontWeight: p.kind === "rank" ? 600 : 500, letterSpacing: -0.5 },
    p.label,
  );
  if (!p.first) return disc;
  // #1: a second ring in the pin's own colour, drawn as a larger disc behind it (no shadow filter).
  const o = p.d + 6;
  return box({ position: "absolute", left: 0, top: 0, width: 0, height: 0 }, box({ position: "absolute", left: p.x - o / 2, top: p.y - o / 2, width: o, height: o, borderRadius: o, background: p.bg }), disc);
}

/** The business's location: a dark badge with a shop on the centre pin's corner, as on the app's map. */
function badge(p: ImagePin): ReactElement {
  const s = Math.max(20, Math.round(p.d * 0.46));
  const off = p.d * 0.36;
  return box(
    { position: "absolute", left: p.x + off - s / 2, top: p.y - off - s / 2, width: s, height: s, borderRadius: s, background: INK.strong, border: "2px solid #ffffff", alignItems: "center", justifyContent: "center" },
    createElement("svg", { width: Math.round(s * 0.55), height: Math.round(s * 0.55), viewBox: "0 0 256 256", fill: "#ffffff" }, createElement("path", { d: STORE_ICON })),
  );
}

function chip(text: string, bg: string, fg: string): ReactElement {
  return box({ padding: "6px 14px", borderRadius: 999, background: bg, color: fg, fontSize: 17, fontWeight: 600 }, text);
}

function header(l: HeatmapLayout, brand: ImageBrand): ReactElement {
  const band = brand.color ? 8 : 0;
  const logo = brand.logo && DRAWABLE_LOGO.test(brand.logo) ? brand.logo : null;
  const mark = logo
    ? createElement("img", { src: logo, height: 52, style: { maxWidth: 240, objectFit: "contain" } })
    : brand.name
      ? box({ fontSize: 22, fontWeight: 700, color: INK.strong, maxWidth: 300 }, brand.name)
      : null;
  const chips = [l.progress ? chip(`Scanning · ${l.progress.done} of ${l.progress.total} points`, INK.warnBg, INK.warn) : null, l.demo ? chip("Demo data", "#f3f3f1", INK.muted) : null].filter(Boolean);
  return box(
    { flexDirection: "column", height: HEAD, borderBottom: `1px solid ${INK.border}` },
    band ? box({ height: band, background: brand.color! }) : null,
    box(
      { flex: 1, alignItems: "center", justifyContent: "space-between", padding: "0 56px", gap: 32 },
      box(
        { flexDirection: "column", flex: 1, minWidth: 0, gap: 6 },
        box({ fontSize: 40, fontWeight: 700, color: INK.strong, letterSpacing: -0.8, lineHeight: 1.1, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }, l.title),
        box({ fontSize: 24, fontWeight: 600, color: INK.fg, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }, `“${l.keyword}”`),
        box({ fontSize: 17, fontWeight: 500, color: INK.subtle, whiteSpace: "nowrap" }, l.details.join("  ·  ")),
      ),
      mark || chips.length ? box({ flexDirection: "column", alignItems: "flex-end", gap: 12 }, mark, ...chips) : null,
    ),
  );
}

function map(l: HeatmapLayout): ReactElement {
  const cx = IMAGE_WIDTH / 2;
  const cy = MAP / 2;
  const reach = (l.size / 2) * l.step;
  const outline = l.shape === "circle" ? { borderRadius: reach * 2 } : { borderRadius: 18 };
  const center = l.pins.find((p) => p.center);
  // Faint lines halfway between points, like a street grid under the pins. Plain boxes: a repeating
  // background would cost satori and resvg far more time.
  const lines: ReactElement[] = [];
  const first = (c: number) => ((c - l.step / 2) % l.step + l.step) % l.step;
  for (let x = first(cx); x < IMAGE_WIDTH; x += l.step) lines.push(box({ position: "absolute", left: Math.round(x), top: 0, width: 1, height: MAP, background: INK.line }));
  for (let y = first(cy); y < MAP; y += l.step) lines.push(box({ position: "absolute", left: 0, top: Math.round(y), width: IMAGE_WIDTH, height: 1, background: INK.line }));
  return box(
    { position: "relative", width: IMAGE_WIDTH, height: MAP, background: INK.land },
    ...lines,
    // The grid's footprint, a shade lighter than the land around it.
    box({ position: "absolute", left: cx - reach, top: cy - reach, width: reach * 2, height: reach * 2, background: "rgba(255,255,255,0.55)", border: `1px solid ${INK.border}`, ...outline }),
    ...l.pins.map((p) => pin({ ...p, y: p.y - HEAD })),
    center && center.kind !== "pending" ? badge({ ...center, y: center.y - HEAD }) : null,
    // North arrow and scale bar, top left and bottom left.
    box(
      { position: "absolute", left: 28, top: 24, flexDirection: "column", alignItems: "center", color: INK.muted, fontSize: 15, fontWeight: 700 },
      createElement("svg", { width: 18, height: 22, viewBox: "0 0 18 22" }, createElement("path", { d: "M9 0 L17 22 L9 17 L1 22 Z", fill: INK.muted })),
      "N",
    ),
    box(
      { position: "absolute", left: 28, bottom: 24, flexDirection: "column", gap: 6, color: INK.muted, fontSize: 15, fontWeight: 600 },
      l.scale.label,
      box({ width: l.scale.px, height: 8, borderLeft: `2px solid ${INK.muted}`, borderRight: `2px solid ${INK.muted}`, borderBottom: `2px solid ${INK.muted}` }),
    ),
  );
}

const LEGEND = 220;

/** A legend entry: a small pin like the map's, and what it means. */
const sample = (mark: string, ring: string, fg: string, text: string) =>
  box({ alignItems: "center", gap: 8, fontSize: 15, fontWeight: 500, color: INK.subtle }, box({ width: 24, height: 24, borderRadius: 24, background: "#ffffff", border: `2px solid ${ring}`, alignItems: "center", justifyContent: "center", color: fg, fontSize: 13, fontWeight: 600 }, mark), text);

function footer(l: HeatmapLayout, brand: ImageBrand): ReactElement {
  const stops = RANK_SCALE.slice(0, 7).map((s) => `${s.bg} ${(((s.rank - 1) / 19) * 100).toFixed(1)}%`).join(", ");
  const credit = [brand.footer, brand.credit ? "Made with HeatmapSEO" : null].filter(Boolean).join("  ·  ");
  return box(
    { height: FOOT, alignItems: "center", justifyContent: "space-between", padding: "0 56px", borderTop: `1px solid ${INK.border}`, gap: 40 },
    box(
      { gap: 48 },
      ...l.stats.map((s) => box({ flexDirection: "column", gap: 4 }, box({ fontSize: 44, fontWeight: 700, color: INK.strong, letterSpacing: -1, lineHeight: 1 }, s.value), box({ fontSize: 16, fontWeight: 500, color: INK.subtle }, s.label))),
    ),
    box(
      { flexDirection: "column", alignItems: "flex-end", gap: 12 },
      box(
        { alignItems: "center", gap: 16 },
        box(
          { flexDirection: "column", gap: 6, width: LEGEND },
          box({ height: 10, borderRadius: 5, backgroundImage: `linear-gradient(to right, ${stops})` }),
          // Each number under its own place on the scale (10 sits at 9/19 of the way, not halfway).
          box(
            { position: "relative", height: 18, fontSize: 14, fontWeight: 600, color: INK.subtle },
            ...([1, 10, 20] as const).map((r) => box({ position: "absolute", top: 0, left: Math.round(((r - 1) / 19) * LEGEND) - 15, width: 30, justifyContent: "center" }, String(r))),
          ),
        ),
        sample("–", INK.borderStrong, INK.none, "Not found"),
        l.pins.some((p) => p.kind === "error") ? sample("!", INK.bad, INK.bad, "Failed") : null,
      ),
      credit ? box({ fontSize: 14, fontWeight: 500, color: INK.subtle, maxWidth: 520, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }, credit) : null,
    ),
  );
}

/** The element tree satori draws: header, map and footer, in the fonts lib/server/heatmap-png.ts loads ("Inter Tight"). */
export function heatmapTree(l: HeatmapLayout, brand: ImageBrand = PLAIN_BRAND): ReactElement {
  return box({ width: l.width, height: l.height, flexDirection: "column", background: "#ffffff", fontFamily: "Inter Tight", color: INK.fg }, header(l, brand), map(l), footer(l, brand));
}
