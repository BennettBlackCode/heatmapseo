import { parseBusinessInput } from "../parse";
import type { Business } from "../types";
import { mockOpenAt, mockRank, SAMPLE_BUSINESSES } from "./mock";
import type { RankProvider } from "./provider";

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const withOpen = (b: Business): Business => ({ ...b, openNow: mockOpenAt(b, new Date()) });

export const mockProvider: RankProvider = {
  id: "mock",

  async rank(req) {
    // A short pause so the demo fills in like a real scan would.
    await new Promise((r) => setTimeout(r, 420 + (req.points[0].i % 5) * 60));
    return mockRank(req);
  },

  async searchBusinesses(query) {
    const input = parseBusinessInput(query);
    if (input.kind !== "text") {
      // Pasted link, Place ID or coordinates: make a demo business at that spot.
      const anchor = SAMPLE_BUSINESSES[0];
      const lat = input.lat ?? anchor.lat;
      const lng = input.lng ?? anchor.lng;
      const name = input.name ?? (input.kind === "coords" ? "Pinned location" : "Pasted business");
      return [withOpen({
        id: `mock:${input.placeId ?? input.cid ?? `${lat.toFixed(4)},${lng.toFixed(4)}`}:${slug(name)}`,
        name,
        address: input.lat === undefined ? "Demo location · Austin, TX" : `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
        lat,
        lng,
        placeId: input.placeId,
        cid: input.cid,
      })];
    }
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return SAMPLE_BUSINESSES.map(withOpen);
    const hits = SAMPLE_BUSINESSES.filter((b) => words.every((w) => `${b.name} ${b.address} ${b.category}`.toLowerCase().includes(w)));
    if (hits.length) return hits.map(withOpen);
    // Nothing matched: let people demo with their own client's name.
    const anchor = SAMPLE_BUSINESSES[0];
    const name = query.trim().replace(/\b\w/g, (c) => c.toUpperCase());
    return [withOpen({ id: `mock:custom:${slug(name)}`, name, address: "Demo location · Austin, TX", lat: anchor.lat, lng: anchor.lng })];
  },
};
