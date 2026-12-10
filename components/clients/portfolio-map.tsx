"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useAppliedTheme } from "@/lib/use-applied-theme";
import { LngLatBounds, Map as MlMap, Marker } from "maplibre-gl";
import { ArrowRight, CornersOut, X } from "@phosphor-icons/react";
import { loadBaseStyle, readMapPalette, tintMap, tintStyle } from "@/components/geogrid/basemap";
import { focusRing, IconButton } from "@/components/ui/controls";
import { bandOf, type HealthRow, type RankBand } from "@/lib/clients/health";
import { areaOf } from "@/lib/geogrid/format";
import { btnPrimary, card, Change, clientHref } from "./parts";
import { StatusFlag } from "./health-table";

/** Pin colours: the heatmap's own scale, one stop per band. */
const BAND: Record<RankBand, { label: string; bg?: string; fg?: string }> = {
  top3: { label: "1–3", bg: "var(--rank-s1)", fg: "var(--rank-s1-fg)" },
  top10: { label: "4–10", bg: "var(--rank-s4)", fg: "var(--rank-s4-fg)" },
  top20: { label: "11–20", bg: "var(--rank-s6)", fg: "var(--rank-s6-fg)" },
  far: { label: "20+", bg: "var(--rank-s8)", fg: "var(--rank-s8-fg)" },
  none: { label: "No scans" },
};

const CLUSTER_PX = 44;
const pinLabel = (avg: number | null) => (avg == null ? "–" : avg < 10 ? avg.toFixed(1) : String(Math.round(avg)));

function Legend() {
  return (
    <div className={`${card} pointer-events-auto flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2 text-caption font-medium shadow-float`}>
      {(Object.keys(BAND) as RankBand[]).map((k) => (
        <span key={k} className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <i className="size-2.5 rounded-full" style={BAND[k].bg ? { background: BAND[k].bg } : { boxShadow: "inset 0 0 0 1px var(--border-strong)", background: "var(--surface)" }} />
          {BAND[k].label}
        </span>
      ))}
    </div>
  );
}

function PinCard({ row, onClose }: { row: HealthRow; onClose: () => void }) {
  const b = row.client.business;
  return (
    <div className={`${card} gg-fade-up pointer-events-auto w-full p-4 shadow-float sm:w-[320px]`}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-title font-semibold">{b.name}</h3>
          <p className="truncate text-small text-fg-muted">{areaOf(b.address) || b.address}</p>
        </div>
        <button type="button" aria-label="Close" onClick={onClose} className={`-mt-1 -mr-1 grid size-8 shrink-0 place-items-center rounded-full hover:bg-hover ${focusRing}`}>
          <X weight="bold" className="size-3.5" />
        </button>
      </div>
      <dl className="mt-3 grid grid-cols-3 gap-2 rounded-inset bg-surface-2 px-3 py-2.5">
        <div>
          <dt className="text-caption font-medium">Avg rank</dt>
          <dd className="mt-0.5 flex items-baseline gap-1">
            <span className="font-mono text-[20px] leading-6 font-semibold">{row.avgRank == null ? "–" : row.avgRank.toFixed(1)}</span>
            <Change value={row.rankChange} />
          </dd>
        </div>
        <div>
          <dt className="text-caption font-medium">Top 3</dt>
          <dd className="mt-0.5 font-mono text-[20px] leading-6 font-semibold">{row.top3 == null ? "–" : `${Math.round(row.top3 * 100)}%`}</dd>
        </div>
        <div>
          <dt className="text-caption font-medium">GBP</dt>
          <dd className="mt-0.5 font-mono text-[20px] leading-6 font-semibold">{row.gbp ?? "–"}</dd>
        </div>
      </dl>
      <div className="mt-3 flex items-center justify-between gap-2">
        <StatusFlag status={row.status} />
        <Link href={clientHref(row.client.id)} className={btnPrimary}>
          Open <ArrowRight weight="bold" className="size-3.5" />
        </Link>
      </div>
    </div>
  );
}

/** Every client on one map: a pin at its business, showing and coloured by its latest average rank. */
export function PortfolioMap({ rows }: { rows: HealthRow[] }) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const resolvedTheme = useAppliedTheme();
  const placed = useMemo(() => rows.filter((r) => Number.isFinite(r.client.business.lat) && Number.isFinite(r.client.business.lng)), [rows]);

  const bounds = useMemo(() => {
    if (!placed.length) return null;
    const bb = new LngLatBounds();
    for (const r of placed) bb.extend([r.client.business.lng, r.client.business.lat]);
    return bb;
  }, [placed]);

  const fit = (map: MlMap, duration = 450) => {
    if (bounds) map.fitBounds(bounds, { padding: { top: 72, right: 56, bottom: 72, left: 56 }, maxZoom: 12, duration });
  };
  const fitRef = useRef(fit);
  useEffect(() => {
    fitRef.current = fit;
  });

  useEffect(() => {
    const node = el.current;
    if (!node) return;
    let dead = false;
    let map: MlMap | null = null;
    loadBaseStyle()
      .then((style) => {
        if (dead) return;
        map = new MlMap({ container: node, style: tintStyle(style, readMapPalette(node)), center: [-96.5, 38.6], zoom: 3.2, attributionControl: { compact: false }, dragRotate: false, pitchWithRotate: false, touchPitch: false, maxZoom: 17, fadeDuration: 0, canvasContextAttributes: { preserveDrawingBuffer: true } });
        map.touchZoomRotate.disableRotation();
        map.keyboard.disableRotation();
        mapRef.current = map;
        map.once("load", () => {
          if (dead || !map) return;
          fitRef.current(map, 0);
          setReady(true);
        });
      })
      .catch(() => !dead && setFailed(true));
    return () => {
      dead = true;
      mapRef.current = null;
      map?.remove();
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const node = el.current;
    if (ready && map && node) tintMap(map, readMapPalette(node));
  }, [ready, resolvedTheme]);

  // Pins closer than this on screen merge into one cluster pin; clicking it zooms in.
  const [zoom, setZoom] = useState(0);
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const onZoom = () => setZoom(Math.round(map.getZoom() * 4) / 4);
    onZoom();
    map.on("zoomend", onZoom);
    return () => void map.off("zoomend", onZoom);
  }, [ready]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const pts = placed.map((r) => ({ r, at: map.project([r.client.business.lng, r.client.business.lat]) }));
    const groups: (typeof pts)[] = [];
    const taken = new Set<number>();
    pts.forEach((a, i) => {
      if (taken.has(i)) return;
      const g = [a];
      taken.add(i);
      pts.forEach((b, j) => {
        if (!taken.has(j) && Math.hypot(a.at.x - b.at.x, a.at.y - b.at.y) < CLUSTER_PX) {
          g.push(b);
          taken.add(j);
        }
      });
      groups.push(g);
    });

    const markers = groups.map((g) => {
      const anchor = document.createElement("div");
      anchor.className = "gg-anchor";
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "gg-pin";
      btn.dataset.kind = "rank";
      anchor.appendChild(btn);
      if (g.length > 1) {
        const bb = new LngLatBounds();
        g.forEach(({ r }) => bb.extend([r.client.business.lng, r.client.business.lat]));
        btn.textContent = String(g.length);
        btn.style.setProperty("--pin", "40px");
        btn.style.setProperty("--pin-bg", "var(--inverse)");
        btn.style.setProperty("--pin-fg", "var(--inverse-fg)");
        btn.setAttribute("aria-label", `${g.length} clients: ${g.map(({ r }) => r.client.business.name).join(", ")}. Zoom in`);
        btn.title = g.map(({ r }) => r.client.business.name).join("\n");
        btn.addEventListener("click", () => map.fitBounds(bb, { padding: 96, maxZoom: Math.max(map.getZoom() + 2, 12), duration: 450 }));
        anchor.style.zIndex = "2";
        return new Marker({ element: anchor }).setLngLat(bb.getCenter()).addTo(map);
      }
      const r = g[0].r;
      const band = BAND[bandOf(r.avgRank)];
      btn.dataset.kind = r.avgRank == null ? "none" : "rank";
      btn.textContent = pinLabel(r.avgRank);
      if (btn.textContent.length >= 3) btn.dataset.len = "3";
      btn.style.setProperty("--pin", "36px");
      if (band.bg) btn.style.setProperty("--pin-bg", band.bg);
      if (band.fg) btn.style.setProperty("--pin-fg", band.fg);
      if (selected === r.client.id) btn.dataset.selected = "";
      btn.setAttribute("aria-label", `${r.client.business.name}: average rank ${pinLabel(r.avgRank)}`);
      btn.title = r.client.business.name;
      btn.addEventListener("click", () => setSelected((cur) => (cur === r.client.id ? null : r.client.id)));
      anchor.style.zIndex = selected === r.client.id ? "3" : r.avgRank == null ? "0" : "1";
      return new Marker({ element: anchor }).setLngLat([r.client.business.lng, r.client.business.lat]).addTo(map);
    });
    return () => markers.forEach((m) => m.remove());
  }, [ready, placed, selected, zoom]);

  const row = placed.find((r) => r.client.id === selected) ?? null;

  return (
    <div className={`${card} relative mt-[26px] h-[min(72dvh,680px)] min-h-[420px] overflow-hidden`}>
      <div ref={el} className={`gg-map absolute inset-0 transition-opacity duration-300 ${ready ? "opacity-100" : "opacity-0"}`} />
      {!ready && !failed && <div className="absolute inset-0 animate-pulse bg-map-land" aria-hidden />}
      {failed && (
        <div className="absolute inset-0 grid place-items-center bg-map-land p-6 text-center">
          <p className="max-w-[260px] text-small font-medium">The basemap couldn&apos;t load. Check your connection and reload.</p>
        </div>
      )}
      <div className="pointer-events-none absolute inset-x-3 top-3 flex items-start gap-2">
        <Legend />
        <div className="flex-1" />
        <div className="pointer-events-auto">
          <IconButton label="Fit every client" onClick={() => mapRef.current && fit(mapRef.current)} className="shadow-float">
            <CornersOut weight="bold" className="size-4" />
          </IconButton>
        </div>
      </div>
      {row && (
        <div className="pointer-events-none absolute inset-x-3 bottom-8 sm:right-auto">
          <PinCard row={row} onClose={() => setSelected(null)} />
        </div>
      )}
    </div>
  );
}
