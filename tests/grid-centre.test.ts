import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { rememberedSetup, runSettings } from "../lib/geogrid/setup-defaults";
import { parsePoint } from "../tools/geogrid/parse";
import { autocomplete, locate } from "../tools/geogrid/places";
import { newScan } from "../tools/geogrid/scan";
import type { GridSpec, Scan } from "../tools/geogrid/types";

const BUSINESS = { id: "biz-1", name: "Radiant Plumbing", address: "Austin, TX", lat: 30.27, lng: -97.74 };
const GRID: GridSpec = { shape: "square", size: 7, spacing: 1, unit: "mi", center: { lat: 30.27, lng: -97.74 }, disabled: [] };
const scan = (over: Partial<Parameters<typeof newScan>[0]> & { id: string; createdAt: string }): Scan =>
  newScan({ runId: over.id, business: BUSINESS, keyword: "plumber", grid: GRID, depth: 20, zoom: 14, provider: "mock", ...over });

test("the Centre box takes pasted coordinates and Google Maps links, and nothing else without a search", () => {
  assert.deepEqual(parsePoint("30.5083, -97.6789"), { lat: 30.5083, lng: -97.6789 });
  assert.deepEqual(parsePoint("https://www.google.com/maps/@30.5083,-97.6789,14z"), { lat: 30.5083, lng: -97.6789 });
  assert.deepEqual(parsePoint("https://www.google.com/maps/place/Round+Rock,+TX/@30.51,-97.69,12z/data=!3d30.5082551!4d-97.678896"), { lat: 30.5082551, lng: -97.678896 });
  assert.equal(parsePoint("Round Rock, TX"), null);
  assert.equal(parsePoint("78664"), null);
  assert.equal(parsePoint("95.1, 10.2"), null, "not a latitude");
});

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

/** Records what is sent to Google and answers with `reply`. */
function fakeGoogle(reply: object) {
  const sent: { url: string; headers: Record<string, string>; body: Record<string, unknown> | null }[] = [];
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    sent.push({ url: String(url), headers: (init?.headers ?? {}) as Record<string, string>, body: init?.body ? JSON.parse(String(init.body)) : null });
    return new Response(JSON.stringify(reply), { status: 200, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
  return sent;
}

test("town and ZIP search asks Google for any kind of place near the grid; the business search asks for businesses", async () => {
  const sent = fakeGoogle({ suggestions: [{ placePrediction: { placeId: "ChIJroundrock000", structuredFormat: { mainText: { text: "Round Rock" }, secondaryText: { text: "TX, USA" } } } }] });
  const found = await autocomplete("key", "round rock", "s1", { lat: 30.27, lng: -97.74 }, true);
  assert.deepEqual(found, [{ placeId: "ChIJroundrock000", name: "Round Rock", secondary: "TX, USA" }]);
  assert.equal(sent[0].body!.includedPrimaryTypes, undefined, "towns, ZIP codes and addresses too");
  assert.deepEqual(sent[0].body!.locationBias, { circle: { center: { latitude: 30.27, longitude: -97.74 }, radius: 50000 } });
  await autocomplete("key", "radiant plumbing", "s2");
  assert.deepEqual(sent[1].body!.includedPrimaryTypes, ["establishment"]);
});

test("locating a picked place asks only for its location, the cheapest details call, in the same session", async () => {
  const sent = fakeGoogle({ location: { latitude: 30.5082551, longitude: -97.678896 } });
  assert.deepEqual(await locate("key", "ChIJroundrock000", "s1"), { lat: 30.5082551, lng: -97.678896 });
  assert.equal(sent[0].headers["X-Goog-FieldMask"], "location");
  assert.match(sent[0].url, /places\/ChIJroundrock000\?sessionToken=s1$/);
  fakeGoogle({});
  assert.equal(await locate("key", "ChIJnowhere00000"), null);
});

test("a business's next scan starts on its last grid, keeping a moved centre and the points switched off", () => {
  const moved: GridSpec = { ...GRID, size: 9, spacing: 0.75, center: { lat: 30.5083, lng: -97.6789 }, disabled: [0, 8, 72] };
  const scans = [
    scan({ id: "new", createdAt: "2026-12-10T15:00:00Z", grid: moved }),
    scan({ id: "old", createdAt: "2026-12-01T15:00:00Z", grid: { ...GRID, size: 5 } }),
  ];
  const next = rememberedSetup(BUSINESS, scans)!;
  assert.deepEqual(next.grid, moved);
  assert.equal(next.depth, 20);
  assert.equal(next.pack, false);
  assert.notEqual(next.grid.disabled, moved.disabled, "a copy, not the scan's own array");
  assert.equal(rememberedSetup({ id: "never-scanned" }, scans), null);
});

test("a grid that was left on the business keeps following the business", () => {
  const onBusiness = scan({ id: "a", createdAt: "2026-12-10T15:00:00Z", grid: { ...GRID, center: { lat: 30.2701, lng: -97.7401 }, disabled: [3] } });
  const next = rememberedSetup(BUSINESS, [onBusiness])!;
  assert.equal(next.grid.center, null);
  assert.deepEqual(next.grid.disabled, [3]);
});

test("a run with a 3-pack scan starts the next one with the 3-pack on, at the Maps scan's depth", () => {
  const maps = scan({ id: "m1", runId: "run1", createdAt: "2026-12-10T15:00:00Z", depth: 50, source: "maps" });
  const pack = scan({ id: "p1", runId: "run1", createdAt: "2026-12-10T15:00:00Z", depth: 10, source: "pack" });
  const other = scan({ id: "m0", runId: "run0", createdAt: "2026-12-01T15:00:00Z", source: "maps" });
  assert.deepEqual(runSettings(pack, [maps, pack, other]), { depth: 50, pack: true });
  assert.deepEqual(runSettings(maps, [maps, pack, other]), { depth: 50, pack: true });
  assert.deepEqual(runSettings(other, [maps, pack, other]), { depth: 20, pack: false });
  // A 3-pack scan on its own reads 10, which isn't a depth setup offers: it falls back to 20.
  assert.deepEqual(runSettings(pack, [pack]), { depth: 20, pack: true });
  assert.equal(rememberedSetup(BUSINESS, [pack, maps, other])!.pack, true);
});
