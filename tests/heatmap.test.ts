import "./hosted.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, test } from "node:test";
import { saveBranding } from "../lib/server/branding";
import { scanUpsert } from "../lib/server/d1";
import { FONT_FILES, heatmapCacheKey, heatmapFonts, heatmapPng, imageBrand, renderHeatmapPng, sharedHeatmap, toBase64, workspaceHeatmap } from "../lib/server/heatmap-png";
import { HEATMAP_RENDER_VERSION, heatmapLayout, PLAIN_BRAND, pinColors, RANK_SCALE } from "../tools/geogrid/heatmap-image";
import { activePoints } from "../tools/geogrid/grid";
import { mockRank, SAMPLE_BUSINESSES } from "../tools/geogrid/providers/mock";
import { finishScan, mergeResults, newScan } from "../tools/geogrid/scan";
import type { GridShape, Scan } from "../tools/geogrid/types";
import { compactPng, decodePng, unfilter } from "../lib/server/png";
import { memoryDb } from "./d1.mjs";

const realFetch = globalThis.fetch;
const STRIPE = { STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY, STRIPE_PRICE_PRO: process.env.STRIPE_PRICE_PRO };
afterEach(() => {
  globalThis.fetch = realFetch;
  Object.assign(process.env, STRIPE);
  delete (globalThis as { caches?: unknown }).caches;
});

/** A demo scan: the mock provider's ranks for a sample business, finished unless `upTo` stops it early. */
function demo(size: number, shape: GridShape = "square", upTo?: number): Scan {
  const business = SAMPLE_BUSINESSES[0];
  const grid = { shape, size, spacing: 0.5, unit: "mi" as const, center: { lat: business.lat, lng: business.lng }, disabled: [] };
  const scan = newScan({ id: `demo-${shape}-${size}`, runId: "run", business, keyword: "emergency plumber", grid, depth: 20, zoom: 13, provider: "mock", device: "mobile" });
  const points = activePoints(grid);
  const merged = mergeResults(scan, mockRank({ business, keyword: scan.keyword, points: upTo === undefined ? points : points.slice(0, upTo), depth: 20 }));
  return upTo === undefined ? finishScan(merged) : merged;
}

/** A finished 3×3 scan with these ranks (null: not in the results), for the stored-scan tests. */
function stored(id: string, ranks: (number | null)[]): Scan {
  const s = demo(3);
  return { ...s, id, runId: id, provider: "dataforseo", points: s.points.map((p, n) => ({ ...p, ranked: ranks[n] === null ? [1, 2, 3] : [...Array(ranks[n]! - 1).keys()].map((k) => k + 1).concat(0) })) };
}

/** Serves the image's fonts from public/, as the Worker's static assets would. */
function serveFonts() {
  const asked: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const path = new URL(String(input)).pathname;
    asked.push(path);
    return new Response(readFileSync(new URL(`../public${path}`, import.meta.url)));
  }) as typeof fetch;
  return asked;
}

const pngSize = (png: Uint8Array) => {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
};

test("pin colours are the app's rank scale, stop for stop", () => {
  const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
  const light = css.slice(0, css.indexOf("--rank-s8-fg") + 40);
  RANK_SCALE.forEach(({ rank, bg, fg }, n) => {
    assert.match(light, new RegExp(`--rank-s${n + 1}: ${bg}; --rank-s${n + 1}-fg: ${fg};`), `stop ${n + 1}`);
    assert.deepEqual(pinColors(rank), { bg, fg }, `rank ${rank}`);
  });
  assert.equal(pinColors(1).bg, "#0d9353", "1-3 are green");
  assert.equal(pinColors(3).bg, "#4fb548");
  assert.equal(pinColors(7).bg, "#f0c22e", "the middle is yellow to orange");
  assert.equal(pinColors(10).bg, "#f39130");
  assert.equal(pinColors(20).bg, "#d2333f", "and the tail red");
  const mid = pinColors(2).bg;
  assert.ok(mid !== "#0d9353" && mid !== "#4fb548", "between two stops the colour is mixed");
});

test("every point is a pin: ranks as numbers, not found as a white dash", () => {
  const scan = stored("s1", [1, 2, null, 4, 12, null, 3, 20, 7]);
  const { pins, stats, details, progress } = heatmapLayout(scan);
  assert.equal(pins.length, 9);
  assert.deepEqual(
    pins.map((p) => p.label),
    ["1", "2", "–", "4", "12", "–", "3", "20", "7"],
  );
  for (const p of pins.filter((x) => x.label === "–")) assert.deepEqual([p.kind, p.bg], ["none", "#ffffff"]);
  assert.deepEqual(
    pins.filter((p) => p.first).map((p) => p.i),
    [0],
    "#1 is marked",
  );
  assert.equal(pins.filter((p) => p.center).length, 1, "the business sits on the centre point");
  assert.equal(pins.find((p) => p.center)?.i, 4);
  assert.deepEqual(
    stats.map((s) => s.label),
    ["Average rank", "In the top 3", "Found"],
  );
  assert.equal(stats[2].value, "78%", "7 of 9 found");
  assert.ok(details.includes("3×3 grid") && details.includes("0.5 mi apart"), details.join(" · "));
  assert.equal(progress, null);
});

test("a circle grid draws only the points inside the circle, laid out as the scan was", () => {
  const square = heatmapLayout(demo(9));
  const circle = heatmapLayout(demo(9, "circle"));
  assert.equal(square.pins.length, 81);
  assert.equal(circle.pins.length, activePoints(demo(9, "circle").grid).length);
  assert.ok(circle.pins.length < 81 && circle.pins.length > 50, String(circle.pins.length));
  assert.equal(circle.shape, "circle");
  assert.ok(circle.details.includes("9×9 circle"));
  // Same geometry: a point keeps its place, so the corners are simply missing from the circle.
  const at = (l: typeof square, i: number) => l.pins.find((p) => p.i === i);
  assert.deepEqual([at(circle, 40)?.x, at(circle, 40)?.y], [at(square, 40)?.x, at(square, 40)?.y]);
  assert.equal(at(circle, 0), undefined);
  const big = heatmapLayout(demo(21));
  assert.equal(big.pins.length, 441);
  for (const p of big.pins) assert.ok(p.x - p.d / 2 >= 0 && p.x + p.d / 2 <= big.width, "every pin is on the image");
});

test("a scan still collecting shows what is in, and says so", () => {
  const scan = demo(9, "square", 30);
  const l = heatmapLayout(scan);
  assert.equal(l.pins.filter((p) => p.kind === "pending").length, 51);
  assert.deepEqual(l.progress, { done: 30, total: 81 });
  assert.ok(l.demo, "demo data is labelled");
});

test("the image renders to a PNG in the app's font", async () => {
  const asked = serveFonts();
  const fonts = await heatmapFonts("https://app.example.test");
  assert.deepEqual(asked.sort(), Object.values(FONT_FILES).sort());
  assert.ok(fonts.every((f) => f.name === "Inter Tight" && f.data.byteLength > 100_000));
  for (const scan of [demo(9), demo(21, "circle")]) {
    const png = await renderHeatmapPng(scan, PLAIN_BRAND, fonts);
    assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], "a PNG");
    assert.deepEqual(pngSize(png), { width: 1200, height: 1280 });
    assert.ok(png.byteLength < 300_000, `${png.byteLength} bytes`);
  }
});

test("the cache key is the scan, the render version and what is drawn", () => {
  const scan = demo(9);
  const ORIGIN = "https://app.example.test";
  const key = heatmapCacheKey(ORIGIN, "org-a", scan, PLAIN_BRAND);
  assert.match(key, new RegExp(`^https://app\\.example\\.test/_cache/heatmap/org-a/${scan.id}/v${HEATMAP_RENDER_VERSION}-[0-9a-f]{8}\\.png$`));
  assert.equal(heatmapCacheKey(ORIGIN, "org-a", structuredClone(scan), { ...PLAIN_BRAND }), key, "the same drawing, the same key");
  assert.notEqual(heatmapCacheKey(ORIGIN, "org-b", scan, PLAIN_BRAND), key, "per workspace");
  assert.notEqual(heatmapCacheKey(ORIGIN, "org-a", scan, { ...PLAIN_BRAND, logo: "data:image/png;base64,iVBORw0KGgo=" }), key, "a new logo");
  assert.notEqual(heatmapCacheKey(ORIGIN, "org-a", scan, { ...PLAIN_BRAND, credit: true }), key, "the credit line");
  assert.notEqual(heatmapCacheKey(ORIGIN, "org-a", { ...scan, keyword: "drain cleaning" }, PLAIN_BRAND), key, "a changed scan");
});

test("a finished scan's image is cached; one still collecting is drawn every time", async () => {
  serveFonts();
  const store = new Map<string, Uint8Array<ArrayBuffer>>();
  const puts: string[] = [];
  (globalThis as { caches?: unknown }).caches = {
    default: {
      match: async (key: string) => (store.has(key) ? new Response(store.get(key)) : undefined),
      put: async (key: string, res: Response) => {
        puts.push(key);
        store.set(key, new Uint8Array(await res.arrayBuffer()));
      },
    },
  };
  const done = demo(5);
  const first = await heatmapPng(done, "org-a", PLAIN_BRAND, "https://app.example.test");
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual([first.cached, first.final, puts.length], [false, true, 1]);
  const again = await heatmapPng(done, "org-a", PLAIN_BRAND, "https://app.example.test");
  assert.deepEqual([again.cached, again.png.byteLength], [true, first.png.byteLength]);

  const running = demo(5, "square", 10);
  for (let n = 0; n < 2; n++) {
    const out = await heatmapPng(running, "org-a", PLAIN_BRAND, "https://app.example.test");
    assert.deepEqual([out.cached, out.final], [false, false]);
  }
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(puts.length, 1, "nothing cached for a running scan");
});

async function org(db: ReturnType<typeof memoryDb>, id: string, plan: string) {
  await db.prepare(`INSERT INTO organization (id, name, slug, "createdAt", plan, scans_used, portal_domain_addon) VALUES (?1, ?1, ?1, ?2, ?3, 0, 1)`).bind(id, new Date().toISOString(), plan).run();
}
const TOKEN = "T".repeat(32);

test("a share link opens its own scan's image, and nothing else", async () => {
  const db = memoryDb();
  await org(db, "agency", "pro");
  await org(db, "other", "pro");
  await scanUpsert(db, "agency", stored("s1", [1, 2, 3, 4, 5, 6, 7, 8, 9])).run();
  await db.prepare("UPDATE scans SET share_token = ?1 WHERE id = 's1'").bind(TOKEN).run();

  const shared = await sharedHeatmap(db, TOKEN, null);
  assert.equal(shared?.scan.id, "s1");
  assert.equal(shared?.orgId, "agency");
  assert.equal(await sharedHeatmap(db, "W".repeat(32), null), null, "a wrong token");
  await db.prepare("UPDATE scans SET share_token = NULL WHERE id = 's1'").run();
  assert.equal(await sharedHeatmap(db, TOKEN, null), null, "a link that was turned off");
  await db.prepare("UPDATE scans SET share_token = ?1 WHERE id = 's1'").bind(TOKEN).run();

  // An audit's link is a share link too, but it has no heatmap.
  await db.prepare("INSERT INTO gbp_audits (id, created_at, business_key, score, summary, data, org_id, share_token) VALUES ('a1', '2026-12-01', 'b', 50, '{}', '{}', 'agency', ?1)").bind("A".repeat(32)).run();
  assert.equal(await sharedHeatmap(db, "A".repeat(32), null), null, "only a scan's link");

  // On a portal domain only the agency's own links open.
  await db.prepare("INSERT INTO portal_domains (org_id, hostname, status, created_at, updated_at) VALUES ('other', 'reports.other.com', 'active', '2026-12-01', '2026-12-01'), ('agency', 'reports.agency.com', 'active', '2026-12-01', '2026-12-01')").run();
  assert.equal(await sharedHeatmap(db, TOKEN, "reports.other.com"), null, "another agency's domain");
  assert.equal(await sharedHeatmap(db, TOKEN, "unknown.example.com"), null);
  assert.equal((await sharedHeatmap(db, TOKEN, "reports.agency.com"))?.scan.id, "s1");
});

test("the API's image is only ever one of the workspace's own scans", async () => {
  const db = memoryDb();
  await org(db, "agency", "pro");
  await org(db, "other", "pro");
  await scanUpsert(db, "other", stored("theirs", [1, 1, 1, 1, 1, 1, 1, 1, 1])).run();
  await scanUpsert(db, "agency", stored("ours", [2, 2, 2, 2, 2, 2, 2, 2, 2])).run();
  assert.equal((await workspaceHeatmap(db, "agency", "pro", "ours"))?.scan.id, "ours");
  assert.equal(await workspaceHeatmap(db, "agency", "pro", "theirs"), null, "another workspace's scan");
  assert.equal(await workspaceHeatmap(db, "agency", "pro", "nope"), null);
});

test("the image follows the share link's white label", async () => {
  const db = memoryDb();
  await org(db, "agency", "pro");
  await org(db, "starter", "free");
  const logo = "data:image/png;base64,iVBORw0KGgo=";
  await saveBranding(db, "agency", { name: "Northside SEO", logo, color: "#112233", footerText: "Prepared by Northside" });
  await saveBranding(db, "starter", { name: "Starter SEO", logo, color: "#445566" });

  const pro = await imageBrand(db, "agency", "pro");
  assert.deepEqual(pro, { name: "Northside SEO", logo, color: "#112233", footer: "Prepared by Northside", credit: true });
  await saveBranding(db, "agency", { name: "Northside SEO", logo, color: "#112233", hideBranding: true });
  assert.equal((await imageBrand(db, "agency", "pro")).credit, false, "the agency hid the HeatmapSEO name");
  assert.deepEqual(await imageBrand(db, "starter", "free"), { ...PLAIN_BRAND, credit: true }, "a plan without branding gets the plain image, with the credit");
  assert.equal((await imageBrand(db, "agency", "pro", "reports.agency.com")).credit, false, "never the HeatmapSEO name on a portal domain");

  for (const k of Object.keys(STRIPE)) delete process.env[k];
  const self = await imageBrand(db, "starter", "selfhost");
  assert.equal(self.credit, false, "a self-host shows no hosted branding");
  assert.equal(self.logo, logo, "but its own logo");
});

test("base64 for MCP image content round-trips", () => {
  const bytes = new Uint8Array(100_000).map((_, i) => (i * 7) % 256);
  assert.deepEqual(new Uint8Array(Buffer.from(toBase64(bytes), "base64")), bytes);
});

test("the PNG is re-encoded smaller with the same pixels", async () => {
  serveFonts();
  const fonts = await heatmapFonts("https://app.example.test");
  const { ImageResponse } = await import("next/og");
  const { heatmapTree } = await import("../tools/geogrid/heatmap-image");
  const layout = heatmapLayout(demo(9));
  const drawn = new Uint8Array(await new ImageResponse(heatmapTree(layout, PLAIN_BRAND), { width: layout.width, height: layout.height, fonts }).arrayBuffer());
  const small = await compactPng(drawn);
  assert.ok(small.byteLength < drawn.byteLength, `${small.byteLength} < ${drawn.byteLength}`);
  const [a, b] = [await decodePng(drawn), await decodePng(small)];
  assert.ok(a && b);
  assert.deepEqual([b.width, b.height], [a.width, a.height]);
  assert.ok(Buffer.from(a.rgba).equals(Buffer.from(b.rgba)), "every pixel the same");
  assert.equal(small[25], 2, "RGB");

  const notPng = new Uint8Array([1, 2, 3]);
  assert.equal(await compactPng(notPng), notPng, "anything else is passed through");
});

test("PNG row filters are undone, all five kinds", () => {
  // Two rows of two RGB pixels each, encoded with each filter by hand.
  const px = [10, 20, 30, 40, 50, 60, 15, 25, 35, 45, 55, 65];
  const at = (i: number) => px[i] ?? 0;
  const row1 = [0, ...px.slice(0, 6)];
  const encode = (f: number) =>
    [f].concat(
      px.slice(6).map((v, x) => {
        const a = x >= 3 ? at(6 + x - 3) : 0;
        const b = at(x);
        const c = x >= 3 ? at(x - 3) : 0;
        const pred = f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : f === 4 ? (Math.abs(b - c) <= Math.abs(a - c) && Math.abs(b - c) <= Math.abs(a + b - 2 * c) ? a : Math.abs(a - c) <= Math.abs(a + b - 2 * c) ? b : c) : 0;
        return (v - pred) & 255;
      }),
    );
  for (const f of [0, 1, 2, 3, 4]) assert.deepEqual([...unfilter(new Uint8Array([...row1, ...encode(f)]), 2, 2, 3)], px, `filter ${f}`);
});
