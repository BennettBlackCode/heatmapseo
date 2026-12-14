import { sourceOf, SOURCE_LABEL } from "@/tools/geogrid/scan";
import type { Scan } from "@/tools/geogrid/types";

const dateFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
const dateYearFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });
const timeFmt = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" });
const weekdayFmt = new Intl.DateTimeFormat("en-US", { weekday: "short" });

export const fmtDate = (iso: string) => dateFmt.format(new Date(iso));
export const fmtDateYear = (iso: string) => dateYearFmt.format(new Date(iso));
export const fmtTime = (iso: string) => timeFmt.format(new Date(iso));
export const fmtWeekday = (iso: string) => weekdayFmt.format(new Date(iso));
export const fmtDateTime = (iso: string) => `${fmtDate(iso)}, ${fmtTime(iso)}`;

export const pct = (v: number) => `${Math.round(v * 100)}%`;
export const rank1 = (v: number | null) => (v === null ? "–" : v.toFixed(1));

export function openLabel(open: boolean | null) {
  return open === null ? "Open status unknown" : open ? "Open during scan" : "Closed during scan";
}

/** Reasons two scans aren't a like-for-like comparison. Empty = safe to compare. */
export function compareWarnings(a: Scan, b: Scan): string[] {
  const out: string[] = [];
  const ga = a.grid;
  const gb = b.grid;
  if (ga.shape !== gb.shape || ga.size !== gb.size) out.push("The grids are different shapes or sizes, so only shared points are compared.");
  else if (Math.abs(ga.spacing * (ga.unit === "mi" ? 1.609344 : 1) - gb.spacing * (gb.unit === "mi" ? 1.609344 : 1)) > 0.01) out.push("Point spacing differs between the scans, so points don't sit in the same places.");
  if (Math.abs(ga.center.lat - gb.center.lat) > 0.0005 || Math.abs(ga.center.lng - gb.center.lng) > 0.0005) out.push("The grids are centred on different spots.");
  if (a.openAtScan !== null && b.openAtScan !== null && a.openAtScan !== b.openAtScan) out.push(`The business was ${a.openAtScan ? "open" : "closed"} for one scan and ${b.openAtScan ? "open" : "closed"} for the other. Google ranks closed businesses lower, so part of the change may be opening hours.`);
  else {
    const ha = new Date(a.createdAt).getHours() + new Date(a.createdAt).getMinutes() / 60;
    const hb = new Date(b.createdAt).getHours() + new Date(b.createdAt).getMinutes() / 60;
    const gap = Math.min(Math.abs(ha - hb), 24 - Math.abs(ha - hb));
    if (gap >= 3) out.push(`The scans ran at different times of day (${fmtTime(a.createdAt)} and ${fmtTime(b.createdAt)}). Ranks shift through the day.`);
  }
  const named = (s: Scan) => (sourceOf(s) === "pack" ? "the 3-pack on Google Search" : SOURCE_LABEL.maps);
  if (sourceOf(a) !== sourceOf(b)) out.push(`One scan reads ${named(a)} and the other reads ${named(b)}. Google ranks the two a little differently.`);
  if (a.depth !== b.depth) out.push(`Depth differs (${a.depth} vs ${b.depth} results), which changes what counts as "not found".`);
  if (a.provider !== b.provider) out.push("One scan is demo data and the other is real.");
  return out;
}

/** "Austin, TX" from "2110 S Lamar Blvd, Austin, TX 78704, USA". Empty when the address doesn't look like one. */
export function areaOf(address: string) {
  const parts = address.split(",").map((p) => p.trim()).filter(Boolean);
  if (/^(usa|us|united states|canada|uk|united kingdom|australia)$/i.test(parts[parts.length - 1] ?? "")) parts.pop();
  if (parts.length < 3) return "";
  const region = parts[parts.length - 1].replace(/\s*\d[\d\s-]*$/, "").replace(/\s+[A-Z]\d[A-Z].*$/, "").trim();
  const city = parts[parts.length - 2];
  if (!city || /\d/.test(city)) return "";
  return region && region.length <= 24 ? `${city}, ${region}` : city;
}
