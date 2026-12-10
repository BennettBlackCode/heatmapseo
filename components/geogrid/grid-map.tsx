"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef, useState } from "react";
import { useAppliedTheme } from "@/lib/use-applied-theme";
import { Map as MlMap, Marker, type GeoJSONSource } from "maplibre-gl";
import { distanceKm, gridBounds, gridRadius, offset, toKm } from "@/tools/geogrid/grid";
import type { Palette, PinDatum } from "@/tools/geogrid/scale";
import type { GridPoint, GridSpec, LatLng } from "@/tools/geogrid/types";
import { firstLabelLayer, loadBaseStyle, readMapPalette, tintMap, tintStyle } from "./basemap";

export interface GridMapHandle {
  map: MlMap;
  container: HTMLDivElement;
}

interface Padding {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface GridMapProps {
  grid: GridSpec;
  /** Points to draw a pin for. */
  points: GridPoint[];
  /** Pin content by lattice index. Points without an entry show as pending. */
  pins: Map<number, PinDatum>;
  glow?: boolean;
  palette?: Palette;
  selected?: number | null;
  onPinClick?: (i: number) => void;
  /** Where the business is. Drawn as a small marker when the grid is centred elsewhere. */
  business?: LatLng;
  /** Setup screen: let the centre marker drag the whole grid. */
  onCenterDrag?: (c: LatLng) => void;
  /** Faint outline of the area the grid covers. */
  outline?: boolean;
  padding?: Padding;
  /** Re-fit the camera when this changes. */
  fitKey?: string;
  className?: string;
  onReady?: (handle: GridMapHandle | null) => void;
  /** Fade pins that aren't selected (e.g. while a point's list is open). */
  dimOthers?: boolean;
  /** Zoom levels to back off after framing the grid, so the area around it shows too. */
  zoomOut?: number;
  /** No centre marker (nothing picked yet). */
  hideCenter?: boolean;
  /** One extra labelled spot, e.g. where the competitor you're viewing is located. */
  spot?: (LatLng & { label: string }) | null;
  /** A second business's ranks, drawn as a small badge on each pin's corner (the competitor overlay). */
  overlay?: Map<number, PinDatum> | null;
  /** Which result the pins show (scan, keyword, date). When it changes, the pins pop in again from the centre. */
  popKey?: string;
}

const STORE_ICON =
  '<svg viewBox="0 0 256 256" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M232 96a7.9 7.9 0 0 0-.3-2.2l-14.3-50.2A16.1 16.1 0 0 0 202 32H54a16.1 16.1 0 0 0-15.4 11.6L24.3 93.8A7.9 7.9 0 0 0 24 96v16a40 40 0 0 0 16 32v72a8 8 0 0 0 8 8h160a8 8 0 0 0 8-8v-72a40 40 0 0 0 16-32Zm-32 112H56v-57.3a40 40 0 0 0 40-12.3 40 40 0 0 0 64 0 40 40 0 0 0 40 12.3Z"/></svg>';

/** Metres per CSS pixel at zoom 0 for 512px tiles, at the equator. */
const M_PER_PX_Z0 = 78271.517;
const DEFAULT_PADDING: Padding = { top: 56, right: 56, bottom: 56, left: 56 };

let probeCtx: CanvasRenderingContext2D | null = null;
/** Turn any CSS colour (var(), color-mix()) into rgb() that MapLibre and canvas can read. */
export function resolveColor(expr: string, scope: HTMLElement): string {
  let probe = scope.querySelector<HTMLElement>(":scope > [data-probe]");
  if (!probe) {
    probe = document.createElement("i");
    probe.dataset.probe = "";
    probe.style.display = "none";
    scope.appendChild(probe);
  }
  probe.style.color = expr;
  const computed = getComputedStyle(probe).color;
  probeCtx ??= document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  if (!probeCtx) return computed;
  probeCtx.clearRect(0, 0, 1, 1);
  probeCtx.fillStyle = "#000";
  probeCtx.fillStyle = computed;
  probeCtx.fillRect(0, 0, 1, 1);
  const [r, g, b] = probeCtx.getImageData(0, 0, 1, 1).data;
  return `rgb(${r},${g},${b})`;
}

/** `replay`: pop again even though the pin was already showing (a new date, keyword or view). */
function paintPin(btn: HTMLElement, d: PinDatum, animate: boolean, delay: number, replay = false) {
  const prev = btn.dataset.kind;
  btn.dataset.kind = d.kind;
  if (btn.textContent !== d.label) btn.textContent = d.label;
  btn.style.setProperty("--pin-bg", d.bg ?? "");
  btn.style.setProperty("--pin-fg", d.fg ?? "");
  if (d.first) btn.dataset.first = "";
  else delete btn.dataset.first;
  if (d.label.length >= 3) btn.dataset.len = "3";
  else delete btn.dataset.len;
  btn.title = d.title ?? "";
  const shows = d.kind !== "pending";
  if (animate && shows && (replay || prev === undefined || prev === "pending")) {
    if (replay && btn.dataset.pop !== undefined) {
      delete btn.dataset.pop;
      void btn.offsetWidth; // restart the animation
    }
    btn.style.animationDelay = `${delay}ms`;
    btn.dataset.pop = "";
  }
}

export function GridMap({ grid, points, pins, glow = true, palette = "classic", selected = null, onPinClick, business, onCenterDrag, outline = false, padding = DEFAULT_PADDING, fitKey, className = "", onReady, dimOthers = false, hideCenter = false, zoomOut = 0, spot = null, overlay = null, popKey }: GridMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const frameRef = useRef<((m: MlMap, duration: number) => void) | null>(null);
  const markers = useRef(new Map<number, { marker: Marker; btn: HTMLButtonElement; sat: HTMLSpanElement }>());
  const centerMarker = useRef<Marker | null>(null);
  const bizMarker = useRef<Marker | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const resolvedTheme = useAppliedTheme();
  const shownPopKey = useRef(popKey);

  // Latest props for handlers that are attached once.
  const live = useRef({ onPinClick, onCenterDrag, grid, padding, zoomOut });
  useEffect(() => {
    live.current = { onPinClick, onCenterDrag, grid, padding, zoomOut };
  });

  /* ── Create the map once ── */
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let dead = false;
    let map: MlMap | null = null;
    const pinsById = markers.current;

    const frame = (m: MlMap, duration: number) => {
      const { grid: g, padding: pad, zoomOut: out } = live.current;
      const cam = m.cameraForBounds(gridBounds(g), { padding: pad });
      if (!cam) return m.fitBounds(gridBounds(g), { padding: pad, duration });
      const zoom = Math.max(m.getMinZoom(), (cam.zoom ?? m.getZoom()) - out);
      if (duration) m.easeTo({ center: cam.center, zoom, duration });
      else m.jumpTo({ center: cam.center, zoom });
    };
    frameRef.current = frame;

    loadBaseStyle()
      .then((style) => {
        if (dead) return;
        map = new MlMap({
          container: el,
          style: tintStyle(style, readMapPalette(el)),
          bounds: gridBounds(live.current.grid),
          fitBoundsOptions: { padding: live.current.padding },
          attributionControl: { compact: false },
          dragRotate: false,
          pitchWithRotate: false,
          touchPitch: false,
          maxZoom: 17,
          minZoom: 5,
          fadeDuration: 0,
          // Keeps the last frame readable, so PNG export and screenshots always get the map.
          canvasContextAttributes: { preserveDrawingBuffer: true },
        });
        map.touchZoomRotate.disableRotation();
        map.keyboard.disableRotation();
        mapRef.current = map;
        map.once("load", () => {
          if (dead || !map) return;
          setReady(true);
        });
        map.on("error", (e) => console.warn("[map]", e.error?.message ?? e));
        // Until someone pans or zooms by hand, keep the grid framed when the layout changes size.
        let touched = false;
        map.on("movestart", (e) => {
          if ((e as { originalEvent?: unknown }).originalEvent) touched = true;
        });
        map.on("resize", () => {
          if (!touched && map) frame(map, 0);
        });
      })
      .catch(() => !dead && setFailed(true));

    const onClick = (e: MouseEvent) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>("[data-i]");
      if (btn && el.contains(btn)) live.current.onPinClick?.(Number(btn.dataset.i));
    };
    const onAnimEnd = (e: AnimationEvent) => {
      const t = e.target as HTMLElement;
      if (t.dataset?.pop !== undefined) {
        delete t.dataset.pop;
        t.style.animationDelay = "";
      }
    };
    el.addEventListener("click", onClick);
    el.addEventListener("animationend", onAnimEnd);

    return () => {
      dead = true;
      el.removeEventListener("click", onClick);
      el.removeEventListener("animationend", onAnimEnd);
      pinsById.clear();
      centerMarker.current = null;
      bizMarker.current = null;
      mapRef.current = null;
      map?.remove();
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const el = containerRef.current;
    if (!ready || !map || !el) return;
    onReady?.({ map, container: el });
    return () => onReady?.(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  /* ── Camera ── */
  const padKey = `${padding.top},${padding.right},${padding.bottom},${padding.left}`;
  const firstFit = useRef(true);
  const lastFit = useRef<{ key: string; pad: Padding } | null>(null);
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const key = `${fitKey}|${zoomOut}`;
    const prev = lastFit.current;
    const pad = live.current.padding;
    lastFit.current = { key, pad };
    // Only a panel opening or closing: keep the zoom and slide over to make room.
    if (prev && prev.key === key) {
      const dx = (pad.right - prev.pad.right - (pad.left - prev.pad.left)) / 2;
      const dy = (pad.bottom - prev.pad.bottom - (pad.top - prev.pad.top)) / 2;
      if (dx || dy) map.panBy([dx, dy], { duration: 450 });
      return;
    }
    frameRef.current?.(map, firstFit.current ? 0 : 450);
    firstFit.current = false;
  }, [ready, fitKey, padKey, zoomOut]);

  /* ── Pin size follows the zoom, so neighbours never overlap ── */
  const spacingKm = toKm(grid.spacing, grid.unit);
  const lat = grid.center.lat;
  // With an overlay each pin carries a badge, so pins shrink a little to leave it room.
  const hasOverlay = !!overlay;
  useEffect(() => {
    const map = mapRef.current;
    const el = containerRef.current;
    if (!ready || !map || !el) return;
    const pxAtZ0 = (spacingKm * 1000) / (M_PER_PX_Z0 * Math.cos((lat * Math.PI) / 180));
    const size = () => {
      const px = pxAtZ0 * 2 ** map.getZoom();
      el.style.setProperty("--pin", `${Math.max(13, Math.min(hasOverlay ? 32 : 38, px * (hasOverlay ? 0.6 : 0.76))).toFixed(1)}px`);
    };
    size();
    map.on("zoom", size);
    // The glow uses the same maths as a zoom expression, capped once pins stop growing.
    if (map.getLayer("gg-glow")) {
      const cap = 46;
      const r0 = pxAtZ0 * 1.05;
      const zCap = Math.min(23, Math.max(1, Math.log2(cap / r0)));
      map.setPaintProperty("gg-glow", "circle-radius", ["interpolate", ["exponential", 2], ["zoom"], 0, r0, zCap, cap, 24, cap]);
    }
    return () => void map.off("zoom", size);
  }, [ready, spacingKm, lat, hasOverlay]);

  /* ── Theme ── */
  useEffect(() => {
    const map = mapRef.current;
    const el = containerRef.current;
    if (!ready || !map || !el) return;
    tintMap(map, readMapPalette(el));
  }, [ready, resolvedTheme]);

  /* ── Our map layers: coverage outline + glow ── */
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || map.getSource("gg-glow")) return;
    const before = firstLabelLayer(map);
    map.addSource("gg-area", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    map.addLayer({ id: "gg-area-fill", type: "fill", source: "gg-area", paint: { "fill-color": "#000", "fill-opacity": 0.035 } }, before);
    map.addLayer({ id: "gg-area-line", type: "line", source: "gg-area", paint: { "line-color": "#000", "line-width": 1.25, "line-dasharray": [2, 2.5], "line-opacity": 0.5 } }, before);
    map.addSource("gg-glow", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    map.addLayer({ id: "gg-glow", type: "circle", source: "gg-glow", paint: { "circle-color": ["get", "c"], "circle-blur": 1, "circle-opacity": 0.4, "circle-radius": 30 } }, before);
  }, [ready]);

  const gridKey = `${grid.shape}|${grid.size}|${grid.spacing}|${grid.unit}|${grid.center.lat}|${grid.center.lng}`;
  useEffect(() => {
    const map = mapRef.current;
    const el = containerRef.current;
    const src = map?.getSource<GeoJSONSource>("gg-area");
    if (!ready || !map || !el || !src) return;
    if (!outline) return void src.setData({ type: "FeatureCollection", features: [] });
    const g = live.current.grid;
    const r = toKm(gridRadius(g), g.unit) + toKm(g.spacing, g.unit) * 0.5;
    const ring: [number, number][] = [];
    if (g.shape === "circle") {
      for (let a = 0; a <= 72; a++) {
        const p = offset(g.center, Math.cos((a / 72) * Math.PI * 2) * r, Math.sin((a / 72) * Math.PI * 2) * r);
        ring.push([p.lng, p.lat]);
      }
    } else {
      for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]]) {
        const p = offset(g.center, x * r, y * r);
        ring.push([p.lng, p.lat]);
      }
    }
    src.setData({ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [ring] } });
    const ink = resolveColor("var(--fg)", el);
    map.setPaintProperty("gg-area-fill", "fill-color", ink);
    map.setPaintProperty("gg-area-line", "line-color", ink);
  }, [ready, outline, gridKey, resolvedTheme]);

  /* ── Markers: one DOM button per point (real buttons: focusable, themable, crisp text) ── */
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const have = markers.current;
    const want = new Set(points.map((p) => p.i));
    for (const [i, m] of have) {
      if (!want.has(i)) {
        m.marker.remove();
        have.delete(i);
      }
    }
    for (const p of points) {
      const existing = have.get(p.i);
      if (existing) {
        existing.marker.setLngLat([p.lng, p.lat]);
        continue;
      }
      const anchor = document.createElement("div");
      anchor.className = "gg-anchor";
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "gg-pin";
      btn.dataset.i = String(p.i);
      anchor.appendChild(btn);
      const sat = document.createElement("span");
      sat.className = "gg-sat";
      sat.hidden = true;
      sat.setAttribute("aria-hidden", "true");
      anchor.appendChild(sat);
      have.set(p.i, { marker: new Marker({ element: anchor }).setLngLat([p.lng, p.lat]).addTo(map), btn, sat });
    }
  }, [ready, points]);

  useEffect(() => {
    const map = mapRef.current;
    const el = containerRef.current;
    if (!ready || !map || !el) return;
    const c = live.current.grid.center;
    const features: { type: "Feature"; properties: { c: string }; geometry: { type: "Point"; coordinates: [number, number] } }[] = [];
    const cache = new Map<string, string>();
    const useGlow = glow;
    // When the pins show another result (popKey), or most of them change at once, they all pop in again from the centre.
    // A scan filling in point by point, or a new selection, keeps the pins still.
    let shown = 0;
    let changed = 0;
    for (const p of points) {
      const m = markers.current.get(p.i);
      const d = pins.get(p.i);
      if (!m || !d || d.kind === "pending" || m.btn.dataset.kind === undefined || m.btn.dataset.kind === "pending") continue;
      shown++;
      if (m.btn.textContent !== d.label || m.btn.dataset.kind !== d.kind || m.btn.style.getPropertyValue("--pin-bg") !== (d.bg ?? "")) changed++;
    }
    const newResult = popKey !== undefined && popKey !== shownPopKey.current;
    shownPopKey.current = popKey;
    const replay = shown > 0 && (newResult || changed / shown >= 0.3);
    for (const p of points) {
      const m = markers.current.get(p.i);
      if (!m) continue;
      const d = pins.get(p.i) ?? { kind: "pending" as const, label: "" };
      // Pop outward from the centre, capped so big grids don't take long.
      const delay = Math.min(420, distanceKm(p, c) * (140 / Math.max(0.2, spacingKm * 3)));
      paintPin(m.btn, d, true, delay, replay);
      const o = overlay?.get(p.i);
      const showSat = !!o && d.kind !== "pending" && d.kind !== "off";
      m.sat.hidden = !showSat;
      if (showSat && o) {
        m.sat.textContent = o.label;
        m.sat.dataset.kind = o.kind;
        if (o.label.length >= 3) m.sat.dataset.len = "3";
        else delete m.sat.dataset.len;
      }
      m.btn.setAttribute("aria-label", `Row ${p.row + 1}, column ${p.col + 1}: ${d.title ?? d.label}${showSat && o ? `; competitor ${o.title ?? o.label}` : ""}`);
      const isSel = selected === p.i;
      if (isSel) m.btn.dataset.selected = "";
      else delete m.btn.dataset.selected;
      if (dimOthers && selected !== null && !isSel) m.btn.dataset.dim = "";
      else delete m.btn.dataset.dim;
      m.marker.getElement().style.zIndex = isSel ? "3" : d.kind === "none" || d.kind === "pending" ? "0" : "1";
      if (useGlow && d.bg && (d.kind === "rank" || d.kind === "delta")) {
        let color = cache.get(d.bg);
        if (!color) cache.set(d.bg, (color = resolveColor(d.bg, el)));
        features.push({ type: "Feature", properties: { c: color }, geometry: { type: "Point", coordinates: [p.lng, p.lat] } });
      }
    }
    map.getSource<GeoJSONSource>("gg-glow")?.setData({ type: "FeatureCollection", features });
    if (map.getLayer("gg-glow")) map.setPaintProperty("gg-glow", "circle-opacity", Number(getComputedStyle(el).getPropertyValue("--glow-opacity")) || 0.4);
  }, [ready, points, pins, selected, glow, dimOthers, spacingKm, palette, resolvedTheme, overlay, popKey]);

  /* ── Centre + business markers ── */
  const draggable = !!onCenterDrag;
  const cLat = grid.center.lat;
  const cLng = grid.center.lng;
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    if (hideCenter || (centerMarker.current && centerMarker.current.isDraggable() !== draggable)) {
      centerMarker.current?.remove();
      centerMarker.current = null;
      if (hideCenter) return;
    }
    if (!centerMarker.current) {
      const node = document.createElement("div");
      node.className = "gg-center";
      node.innerHTML = STORE_ICON;
      if (draggable) {
        node.dataset.drag = "";
        node.title = "Drag to move the grid";
      } else {
        // Results: a small badge on the centre pin's corner, so its rank stays visible and clickable.
        node.dataset.badge = "";
        node.title = "Business location";
      }
      const marker = new Marker({ element: node, draggable, offset: draggable ? [0, 0] : [14, -14] }).setLngLat([cLng, cLat]).addTo(map);
      node.style.zIndex = "4";
      marker.on("drag", () => {
        const at = marker.getLngLat();
        live.current.onCenterDrag?.({ lat: at.lat, lng: at.lng });
      });
      centerMarker.current = marker;
    } else {
      const at = centerMarker.current.getLngLat();
      if (Math.abs(at.lat - cLat) > 1e-7 || Math.abs(at.lng - cLng) > 1e-7) centerMarker.current.setLngLat([cLng, cLat]);
    }
  }, [ready, draggable, hideCenter, cLat, cLng]);

  const bLat = business?.lat;
  const bLng = business?.lng;
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const away = bLat !== undefined && bLng !== undefined && distanceKm({ lat: bLat, lng: bLng }, { lat: cLat, lng: cLng }) > 0.03;
    if (!away) {
      bizMarker.current?.remove();
      bizMarker.current = null;
      return;
    }
    if (!bizMarker.current) {
      const node = document.createElement("div");
      node.className = "gg-center";
      node.dataset.small = "";
      node.title = "Business location";
      bizMarker.current = new Marker({ element: node }).setLngLat([bLng, bLat]).addTo(map);
      node.style.zIndex = "2";
    } else bizMarker.current.setLngLat([bLng, bLat]);
  }, [ready, bLat, bLng, cLat, cLng]);

  const sLat = spot?.lat;
  const sLng = spot?.lng;
  const sLabel = spot?.label;
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || sLat === undefined || sLng === undefined) return;
    const node = document.createElement("div");
    node.className = "gg-spot";
    node.textContent = sLabel ?? "";
    const marker = new Marker({ element: node, anchor: "bottom", offset: [0, -6] }).setLngLat([sLng, sLat]).addTo(map);
    node.style.zIndex = "5";
    return () => void marker.remove();
  }, [ready, sLat, sLng, sLabel]);

  return (
    <div className={`isolate overflow-hidden ${className}`}>
      <div ref={containerRef} data-palette={palette} className={`gg-map absolute inset-0 transition-opacity duration-300 ${ready ? "opacity-100" : "opacity-0"}`} />
      {!ready && !failed && (
        <div className="absolute inset-0 grid place-items-center bg-map-land">
          <span className="rounded-full bg-surface px-3 py-1.5 text-caption text-fg-subtle shadow-pop">Loading map…</span>
        </div>
      )}
      {failed && (
        <div className="absolute inset-0 grid place-items-center bg-map-land p-6 text-center">
          <p className="max-w-[260px] text-small text-fg-muted">The basemap couldn&apos;t load. Check your connection and reload. Scan data is not affected.</p>
        </div>
      )}
    </div>
  );
}
