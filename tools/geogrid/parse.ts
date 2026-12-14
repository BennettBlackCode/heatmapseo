import type { LatLng } from "./types";

/** What we can read out of something a user pasted into the business box. */
export interface ParsedInput extends Partial<LatLng> {
  kind: "text" | "coords" | "place_id" | "cid" | "maps_url";
  name?: string;
  placeId?: string;
  cid?: string;
}

const NUM = String.raw`(-?\d{1,3}\.\d+)`;

/** Accepts a Google Maps URL, a Place ID, a CID, "lat, lng", or plain search text. */
export function parseBusinessInput(raw: string): ParsedInput {
  const text = raw.trim();

  const coords = text.match(new RegExp(`^${NUM}\\s*,\\s*${NUM}$`));
  if (coords) return { kind: "coords", lat: +coords[1], lng: +coords[2] };

  if (/^(ChIJ|GhIJ|Ei)[\w-]{16,}$/.test(text)) return { kind: "place_id", placeId: text };
  const pid = text.match(/^place_id:([\w-]+)$/i);
  if (pid) return { kind: "place_id", placeId: pid[1] };
  const cidOnly = text.match(/^(?:cid:)?(\d{15,22})$/i);
  if (cidOnly) return { kind: "cid", cid: cidOnly[1] };

  if (/^https?:\/\//i.test(text) && /google\.[a-z.]+\/maps|maps\.google\.|maps\.app\.goo\.gl|goo\.gl\/maps/i.test(text)) {
    const out: ParsedInput = { kind: "maps_url" };
    const name = text.match(/\/maps\/place\/([^/@?]+)/);
    if (name) {
      try {
        out.name = decodeURIComponent(name[1].replace(/\+/g, " "));
      } catch {
        out.name = name[1].replace(/\+/g, " ");
      }
    }
    // !3d…!4d… is the place itself; @lat,lng is only where the camera was.
    const exact = text.match(new RegExp(`!3d${NUM}!4d${NUM}`)) ?? text.match(new RegExp(`@${NUM},${NUM}`)) ?? text.match(new RegExp(`[?&](?:q|ll|query)=${NUM}(?:,|%2C)${NUM}`));
    if (exact) {
      out.lat = +exact[1];
      out.lng = +exact[2];
    }
    const placeId = text.match(/(?:query_place_id=|place_id[:=]|!1s)(ChIJ[\w-]+)/);
    if (placeId) out.placeId = placeId[1];
    const cid = text.match(/[?&]cid=(\d+)/);
    if (cid) out.cid = cid[1];
    // Feature ids look like 0x8644b5…:0x6c8e4f…; the second half is the CID in hex.
    const fid = text.match(/0x[0-9a-f]+:(0x[0-9a-f]+)/i);
    if (!out.cid && fid) {
      try {
        out.cid = BigInt(fid[1]).toString();
      } catch {}
    }
    return out;
  }
  return { kind: "text", name: text };
}

/** A point to centre a grid on, from pasted coordinates or a Google Maps link that carries one. Null for anything else. */
export function parsePoint(raw: string): LatLng | null {
  const p = parseBusinessInput(raw);
  if (p.lat === undefined || p.lng === undefined || Math.abs(p.lat) > 90 || Math.abs(p.lng) > 180) return null;
  return { lat: p.lat, lng: p.lng };
}
