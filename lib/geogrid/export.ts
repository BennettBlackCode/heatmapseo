"use client";

import type { GridMapHandle } from "@/components/geogrid/grid-map";
import { activePoints, describeGrid, ranksOf } from "@/tools/geogrid/grid";
import type { Scan } from "@/tools/geogrid/types";
import { loadBranding, logoImage } from "@/lib/branding/client";
import { fmtDateTime } from "./format";

export function download(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export const fileSlug = (scan: Scan) => `${scan.business.name}-${scan.keyword}-${scan.createdAt.slice(0, 10)}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

const cell = (v: unknown) => {
  const s = v == null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** One row per grid point: where it is, the rank there, and who holds the top 3. */
export function scanCsv(scan: Scan, placeIdx = scan.targetIdx) {
  const ranks = ranksOf(scan, placeIdx);
  const byI = new Map(scan.points.map((p) => [p.i, p]));
  const rows = [["row", "col", "lat", "lng", "rank", "status", "top_1", "top_2", "top_3"]];
  for (const p of activePoints(scan.grid)) {
    const res = byI.get(p.i);
    const rank = ranks.get(p.i);
    const status = !res ? "not scanned" : res.error ? "failed" : rank == null ? "not found" : "found";
    const top = (n: number) => (res && res.ranked[n] !== undefined ? scan.places[res.ranked[n]].name : "");
    rows.push([p.row + 1, p.col + 1, p.lat, p.lng, rank ?? "", status, top(0), top(1), top(2)].map(cell));
  }
  const meta = [`# ${scan.places[placeIdx].name} · "${scan.keyword}" · ${scan.createdAt} · ${describeGrid(scan.grid)} · depth ${scan.depth}${scan.provider === "mock" ? " · DEMO DATA" : ""}`];
  return [...meta, ...rows.map((r) => r.join(","))].join("\n");
}

/** The whole scan as a JSON file. */
export function scanJson(scan: Scan) {
  // The share token is a credential and `lite` is a storage detail: neither belongs in a file.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { shareToken, lite, ...data } = scan;
  return JSON.stringify({ format: "heatmapseo.geogrid.scan", version: 1, scan: data }, null, 2);
}

/**
 * A PNG of the map as it's shown now: basemap + glow come from the WebGL canvas,
 * pins are redrawn from the DOM so the text stays sharp, with a caption strip on top.
 */
export async function mapPng(handle: GridMapHandle, caption: { title: string; subtitle: string; stats: [string, string][]; demo: boolean }): Promise<Blob> {
  const { map, container } = handle;
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  const box = container.getBoundingClientRect();
  const head = 72;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(box.width * dpr);
  canvas.height = Math.round((box.height + head) * dpr);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas isn't available");
  ctx.scale(dpr, dpr);
  const root = getComputedStyle(container);
  const token = (name: string) => root.getPropertyValue(name).trim();
  const sans = getComputedStyle(document.body).fontFamily;
  const mono = getComputedStyle(container.querySelector(".gg-pin") ?? container).fontFamily;

  // WebGL clears its buffer after each frame, so grab it during one.
  await new Promise<void>((resolve) => {
    map.once("render", () => {
      ctx.drawImage(map.getCanvas(), 0, head, box.width, box.height);
      resolve();
    });
    map.triggerRepaint();
  });

  const ring = token("--pin-ring");
  container.querySelectorAll<HTMLElement>(".gg-pin, .gg-center").forEach((el) => {
    const r = el.getBoundingClientRect();
    if (!r.width || r.right < box.left || r.left > box.right || r.bottom < box.top || r.top > box.bottom) return;
    const cs = getComputedStyle(el);
    const cx = r.left - box.left + r.width / 2;
    const cy = r.top - box.top + r.height / 2 + head;
    const rad = r.width / 2;
    ctx.globalAlpha = Number(cs.opacity) || 1;
    ctx.beginPath();
    ctx.arc(cx, cy, rad + 1.5, 0, Math.PI * 2);
    ctx.fillStyle = ring;
    ctx.fill();
    if (el.dataset.first !== undefined) {
      ctx.beginPath();
      ctx.arc(cx, cy, rad + 3.5, 0, Math.PI * 2);
      ctx.fillStyle = cs.backgroundColor;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(cx, cy, rad + 1.5, 0, Math.PI * 2);
      ctx.fillStyle = ring;
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.fillStyle = cs.backgroundColor;
    ctx.fill();
    if (el.dataset.kind === "none" || el.dataset.kind === "off") {
      ctx.lineWidth = 1;
      ctx.strokeStyle = token("--border-strong");
      ctx.stroke();
    }
    const text = el.classList.contains("gg-center") ? "" : (el.textContent ?? "");
    if (text) {
      ctx.fillStyle = cs.color;
      ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text, cx, cy + 0.5);
    } else if (el.classList.contains("gg-center")) {
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(2, rad * 0.3), 0, Math.PI * 2);
      ctx.fillStyle = cs.color;
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  });

  // Caption strip
  ctx.fillStyle = token("--surface");
  ctx.fillRect(0, 0, box.width, head);
  ctx.fillStyle = token("--border");
  ctx.fillRect(0, head - 1, box.width, 1);
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.fillStyle = token("--fg");
  ctx.font = `600 17px ${sans}`;
  ctx.fillText(caption.title, 24, 31, box.width * 0.55);
  ctx.fillStyle = token("--fg-subtle");
  ctx.font = `400 12.5px ${sans}`;
  ctx.fillText(caption.subtitle + (caption.demo ? "  ·  Demo data" : ""), 24, 52, box.width * 0.55);
  let x = box.width - 24;
  ctx.textAlign = "right";
  for (const [label, value] of [...caption.stats].reverse()) {
    ctx.fillStyle = token("--fg");
    ctx.font = `500 19px ${mono}`;
    ctx.fillText(value, x, 33);
    const w = Math.max(ctx.measureText(value).width, 58);
    ctx.fillStyle = token("--fg-subtle");
    ctx.font = `400 11px ${sans}`;
    ctx.fillText(label, x, 52);
    x -= w + 26;
  }
  // Colour key, bottom-left, with the wordmark.
  const lw = 132;
  const lx = 14;
  const ly = head + box.height - 44;
  ctx.fillStyle = token("--surface");
  ctx.globalAlpha = 0.92;
  ctx.beginPath();
  ctx.roundRect(lx, ly, lw + 20, 32, 10);
  ctx.fill();
  ctx.globalAlpha = 1;
  const grad = ctx.createLinearGradient(lx + 10, 0, lx + 10 + lw, 0);
  [0, 0.105, 0.21, 0.315, 0.475, 0.735, 1].forEach((at, n) => grad.addColorStop(at, token(`--rank-s${n + 1}`)));
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.roundRect(lx + 10, ly + 8, lw, 5, 3);
  ctx.fill();
  ctx.fillStyle = token("--fg-subtle");
  ctx.font = `400 9.5px ${mono}`;
  ctx.textAlign = "left";
  ctx.fillText("1", lx + 10, ly + 25);
  ctx.textAlign = "center";
  ctx.fillText("10", lx + 10 + lw * 0.475, ly + 25);
  ctx.textAlign = "right";
  ctx.fillText("20", lx + 10 + lw, ly + 25);
  // The agency's mark (Settings → Whitelabel), else the HeatmapSEO wordmark.
  const brand = await loadBranding();
  const mark = [brand.name ?? (brand.hideBranding || brand.logo ? "" : "HeatmapSEO"), brand.footerText ?? ""].filter(Boolean).join("  ·  ");
  ctx.font = `500 11px ${sans}`;
  const markW = mark ? ctx.measureText(mark).width : 0;
  const logo = brand.logo ? await logoImage(brand.logo) : null;
  const logoH = 22;
  const logoW = logo ? Math.min(120, (logo.naturalWidth / Math.max(1, logo.naturalHeight)) * logoH) : 0;
  if (mark || logo) {
    const w = markW + logoW + (mark && logo ? 8 : 0) + 16;
    const bx = box.width - 14 - w;
    const by = head + box.height - 14 - (logo ? logoH + 8 : 24);
    ctx.fillStyle = token("--surface");
    ctx.globalAlpha = 0.92;
    ctx.beginPath();
    ctx.roundRect(bx, by, w, logo ? logoH + 8 : 24, 8);
    ctx.fill();
    ctx.globalAlpha = 1;
    if (logo) ctx.drawImage(logo, bx + 8, by + 4, logoW, logoH);
    if (mark) {
      ctx.fillStyle = token("--fg");
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.fillText(mark, box.width - 22, by + (logo ? logoH + 8 : 24) / 2 + 0.5);
      ctx.textBaseline = "alphabetic";
    }
  }

  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't render the image"))), "image/png"));
}

export const captionFor = (scan: Scan, placeIdx: number, stats: [string, string][]) => ({
  title: `${scan.places[placeIdx].name} · “${scan.keyword}”`,
  subtitle: `${fmtDateTime(scan.createdAt)} · ${describeGrid(scan.grid)}`,
  stats,
  demo: scan.provider === "mock",
});
