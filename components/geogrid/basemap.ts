/**
 * Basemap: OpenFreeMap vector tiles (free, no API key) drawn with MapLibre.
 * We load their Positron style once and recolour every layer from the --map-*
 * tokens in globals.css, so one style serves light and dark and the map stays
 * quiet enough for the pins to carry the colour.
 */
import type { LayerSpecification, Map as MlMap, StyleSpecification } from "maplibre-gl";

const STYLE_URL = "https://tiles.openfreemap.org/styles/positron";

let stylePromise: Promise<StyleSpecification> | null = null;
export function loadBaseStyle() {
  stylePromise ??= fetch(STYLE_URL).then((r) => {
    if (!r.ok) throw new Error(`Basemap style failed to load (${r.status})`);
    return r.json() as Promise<StyleSpecification>;
  });
  stylePromise.catch(() => (stylePromise = null));
  return stylePromise;
}

export interface MapPalette {
  land: string;
  road: string;
  street: string;
  water: string;
  park: string;
  label: string;
  halo: string;
  building: string;
  boundary: string;
}

export function readMapPalette(el: Element): MapPalette {
  const css = getComputedStyle(el);
  const v = (name: string) => css.getPropertyValue(name).trim();
  return { land: v("--map-land"), road: v("--map-road"), street: v("--map-street"), water: v("--map-water"), park: v("--map-park"), label: v("--map-label"), halo: v("--map-halo"), building: v("--map-building"), boundary: v("--map-boundary") };
}

type Tint = { paint?: Record<string, unknown>; hide?: boolean };

function tintFor(layer: LayerSpecification, p: MapPalette): Tint | null {
  const id = layer.id;
  switch (layer.type) {
    case "background":
      return { paint: { "background-color": p.land } };
    case "fill":
      if (id === "water") return { paint: { "fill-color": p.water } };
      if (id === "park" || id === "landcover_wood") return { paint: { "fill-color": p.park } };
      if (id === "building") return { paint: { "fill-color": p.building, "fill-outline-color": p.building } };
      if (id.startsWith("aeroway")) return { paint: { "fill-color": p.street } };
      return { paint: { "fill-color": p.land } };
    case "line":
      if (id === "waterway") return { paint: { "line-color": p.water } };
      if (id.startsWith("boundary")) return { paint: { "line-color": p.boundary } };
      if (id.includes("pier") || id.includes("dashline")) return { paint: { "line-color": p.land } };
      if (id.includes("motorway") || id.includes("major")) return { paint: { "line-color": p.road } };
      return { paint: { "line-color": p.street } };
    case "symbol":
      if (id.includes("shield")) return { hide: true };
      return { paint: { "text-color": p.label, "text-halo-color": p.halo, "text-halo-width": 1.2 } };
    default:
      return null;
  }
}

/** A recoloured copy of the style, for creating the map. */
export function tintStyle(style: StyleSpecification, p: MapPalette): StyleSpecification {
  return {
    ...style,
    layers: style.layers.map((layer) => {
      const t = tintFor(layer, p);
      if (!t) return layer;
      const next = { ...layer, paint: { ...(layer.paint ?? {}), ...(t.paint ?? {}) } } as LayerSpecification;
      if (t.hide) next.layout = { ...(layer.layout ?? {}), visibility: "none" } as LayerSpecification["layout"];
      return next;
    }),
  };
}

/** Recolour a live map (theme switch). Our own layers (gg-*) are left alone. */
export function tintMap(map: MlMap, p: MapPalette) {
  for (const layer of map.getStyle().layers) {
    if (layer.id.startsWith("gg-")) continue;
    const t = tintFor(layer, p);
    if (!t?.paint) continue;
    for (const [k, v] of Object.entries(t.paint)) map.setPaintProperty(layer.id, k as never, v as never);
  }
}

/** Id of the first label layer: our glow goes right under the labels. */
export function firstLabelLayer(map: MlMap) {
  return map.getStyle().layers.find((l) => l.type === "symbol")?.id;
}
