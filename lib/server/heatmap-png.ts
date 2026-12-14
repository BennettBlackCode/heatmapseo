/**
 * A scan's heatmap as a PNG (tools/geogrid/heatmap-image.ts lays it out), for share links
 * (/share/<token>/heatmap.png), the API (/api/geogrid/scans/<id>/heatmap.png) and MCP's get_scan.
 *
 * Rendered with next/og (satori, then resvg), which OpenNext runs in the Worker. The type is Inter Tight,
 * the app's own, read from the site's static files (public/fonts/heatmap) so it adds nothing to the
 * Worker's size. A finished scan doesn't change, so its PNG is kept in the Cache API, keyed by what is
 * drawn (the scan's points and words, the branding and the render version). A scan still collecting is
 * drawn fresh every time, with what is in so far.
 */
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { ImageResponse } from "next/og";
import { EMPTY_BRANDING } from "../branding/types";
import { HEATMAP_RENDER_VERSION, heatmapLayout, heatmapTree, type HeatmapLayout, type ImageBrand } from "../../tools/geogrid/heatmap-image";
import type { Scan } from "../../tools/geogrid/types";
import { plansOn } from "./billing-env";
import { readBranding } from "./branding";
import type { D1 } from "./d1";
import { can, rulesFor, type Plan } from "./entitlements";
import { compactPng } from "./png";
import { domainOwner } from "./portal-domains";
import { sharedRecord } from "./share";
import { orgPlan } from "./tenant";

export interface ImageFont {
  name: string;
  data: ArrayBuffer;
  weight: 500 | 600 | 700;
  style: "normal";
}

/** Inter Tight in the three weights the image uses, under public/. OFL: public/fonts/heatmap/OFL.txt. */
export const FONT_FILES = { 500: "/fonts/heatmap/InterTight-Medium.ttf", 600: "/fonts/heatmap/InterTight-SemiBold.ttf", 700: "/fonts/heatmap/InterTight-Bold.ttf" } as const;

let fonts: Promise<ImageFont[]> | null = null;

/**
 * The fonts, read once per isolate from the Worker's static assets (or the site itself, under `next dev`).
 * None when they can't be read: then next/og's own font is used, and the next image tries again.
 */
export function heatmapFonts(origin: string): Promise<ImageFont[]> {
  fonts ??= loadFonts(origin).then((loaded) => {
    if (!loaded.length) fonts = null;
    return loaded;
  });
  return fonts;
}

async function loadFonts(origin: string): Promise<ImageFont[]> {
  let assets: { fetch: (url: string) => Promise<Response> } | undefined;
  try {
    assets = (getCloudflareContext().env as unknown as { ASSETS?: typeof assets }).ASSETS;
  } catch {
    // Not in the Worker: read them over HTTP.
  }
  try {
    return await Promise.all(
      Object.entries(FONT_FILES).map(async ([weight, path]) => {
        const url = new URL(path, origin).toString();
        const res = await (assets ? assets.fetch(url) : fetch(url));
        if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
        return { name: "Inter Tight", data: await res.arrayBuffer(), weight: Number(weight) as ImageFont["weight"], style: "normal" as const };
      }),
    );
  } catch (e) {
    console.warn("[heatmap] fonts", e instanceof Error ? e.message : e);
    return [];
  }
}

/** The PNG, drawn now and made smaller (lib/server/png.ts). Throws when it can't be drawn. */
export async function renderHeatmapPng(scan: Scan, brand: ImageBrand, imageFonts: ImageFont[] = [], layout: HeatmapLayout = heatmapLayout(scan)): Promise<Uint8Array<ArrayBuffer>> {
  const res = new ImageResponse(heatmapTree(layout, brand), { width: layout.width, height: layout.height, ...(imageFonts.length ? { fonts: imageFonts } : {}) });
  return compactPng(new Uint8Array(await res.arrayBuffer()));
}

/** 32-bit FNV-1a, as hex: enough to tell two drawings apart in a cache key. */
function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/**
 * Where a finished scan's PNG is kept: the workspace, the scan id and the render version, then a hash of
 * everything drawn (points, words, branding), so a scan that is changed or a new logo gets a new image. On the
 * site's own host (the Cache API keeps a zone's entries), under a path no route serves.
 */
export function heatmapCacheKey(origin: string, orgId: string, scan: Scan, brand: ImageBrand, layout: HeatmapLayout = heatmapLayout(scan)): string {
  return new URL(`/_cache/heatmap/${encodeURIComponent(orgId)}/${encodeURIComponent(scan.id)}/v${HEATMAP_RENDER_VERSION}-${fnv1a(JSON.stringify([layout, brand]))}.png`, origin).toString();
}

/** The Cache API, where there is one (the Worker; not Node, and a no-op on workers.dev). */
function cacheStore(): Cache | null {
  return typeof caches !== "undefined" && "default" in caches ? (caches as unknown as { default: Cache }).default : null;
}

function later(work: Promise<unknown>) {
  try {
    getCloudflareContext().ctx.waitUntil(work.catch(() => undefined));
  } catch {
    void work.catch(() => undefined);
  }
}

/** A finished scan's PNG from the cache, or drawn now (and cached). A running scan is always drawn now. */
export async function heatmapPng(scan: Scan, orgId: string, brand: ImageBrand, origin: string): Promise<{ png: Uint8Array<ArrayBuffer>; cached: boolean; final: boolean }> {
  const layout = heatmapLayout(scan);
  const final = scan.status !== "running";
  const cache = final ? cacheStore() : null;
  const key = cache ? heatmapCacheKey(origin, orgId, scan, brand, layout) : null;
  if (cache && key) {
    const hit = await cache.match(key).catch(() => undefined);
    if (hit) return { png: new Uint8Array(await hit.arrayBuffer()), cached: true, final };
  }
  const png = await renderHeatmapPng(scan, brand, await heatmapFonts(origin), layout);
  if (cache && key) later(cache.put(key, new Response(png, { headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=2592000" } })));
  return { png, cached: false, final };
}

/** File name for a download: business, keyword and date. */
export const heatmapFileName = (scan: Scan) => `${`${scan.business.name}-${scan.keyword}-${scan.createdAt.slice(0, 10)}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "heatmap"}.png`;

/**
 * The PNG as a response. `audience` sets how long a browser may keep a finished scan's image: "public" for a
 * share link, "private" for a signed-in request. A running scan's image is never kept.
 */
export async function heatmapPngResponse(scan: Scan, orgId: string, brand: ImageBrand, opts: { origin: string; audience: "public" | "private"; download?: boolean; headers?: Record<string, string> }): Promise<Response> {
  let out: Awaited<ReturnType<typeof heatmapPng>>;
  try {
    out = await heatmapPng(scan, orgId, brand, opts.origin);
  } catch (e) {
    console.error("[heatmap]", e);
    return new Response("The heatmap image couldn't be drawn. Try again in a moment.", { status: 500, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", ...opts.headers } });
  }
  return new Response(out.png, {
    headers: {
      "Content-Type": "image/png",
      "Content-Length": String(out.png.byteLength),
      "Cache-Control": out.final ? `${opts.audience}, max-age=600` : "no-store",
      "Content-Disposition": `${opts.download ? "attachment" : "inline"}; filename="${heatmapFileName(scan)}"`,
      "X-Heatmap-Cache": out.cached ? "hit" : "miss",
      ...opts.headers,
    },
  });
}

/**
 * What the image shows of the workspace's white label, by the share page's rules
 * (app/share/[token]/page.tsx): the agency's logo, name, colour and footer when its plan includes
 * branding; on its own portal domain no HeatmapSEO name at all; and on the hosted app a small
 * "Made with HeatmapSEO" unless the agency hides it (the free plan always shows it). A self-host
 * never shows it.
 */
export async function imageBrand(db: D1 | null, orgId: string, plan: Plan, portalHost: string | null = null): Promise<ImageBrand> {
  const branding = portalHost || can(plan, "branding") ? await readBranding(db, orgId) : EMPTY_BRANDING;
  const credit = !portalHost && plansOn() && (rulesFor(plan).badge || !branding.hideBranding);
  return { name: branding.name, logo: branding.logo, color: branding.color, footer: branding.footerText, credit };
}

export interface HeatmapSubject {
  scan: Scan;
  orgId: string;
  brand: ImageBrand;
}

/**
 * The scan a share token opens, with the brand to draw it in. Null for a token that opens nothing, or
 * anything but a scan's own link, or (on an agency's portal domain, `portalHost`) another agency's link.
 */
export async function sharedHeatmap(db: D1, token: string, portalHost: string | null): Promise<HeatmapSubject | null> {
  const found = await sharedRecord(db, token);
  if (!found || found.kind !== "scan") return null;
  if (portalHost && (await domainOwner(db, portalHost)) !== found.orgId) return null;
  const plan = await orgPlan(db, found.orgId).catch(() => "free" as const);
  return { scan: JSON.parse(found.data) as Scan, orgId: found.orgId, brand: await imageBrand(db, found.orgId, plan, portalHost) };
}

/** One of the workspace's own scans, with its brand. Null when the workspace has no scan with that id. */
export async function workspaceHeatmap(db: D1, orgId: string, plan: Plan, id: string): Promise<HeatmapSubject | null> {
  const row = await db.prepare("SELECT data FROM scans WHERE id = ?1 AND org_id = ?2").bind(id, orgId).first<{ data: string }>();
  return row ? { scan: JSON.parse(row.data) as Scan, orgId, brand: await imageBrand(db, orgId, plan) } : null;
}

/** Base64 of the PNG, for MCP image content. */
export function toBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
