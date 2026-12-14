import type { Creds } from "../../lib/server/tenant";
import type { Business } from "./types";

/**
 * Google Places (New) for the business picker: instant autocomplete while typing,
 * then one details call on pick. Server-side only, so the key never reaches the
 * browser. Optional: without a Places key (the workspace's or the platform's GOOGLE_PLACES_API_KEY) the picker falls back to the
 * rank provider's own search.
 *
 * Autocomplete omits service-area businesses (no public address). The picker
 * offers the provider's Maps search for those, and details() returns null
 * location for them so the caller can resolve it through the provider.
 *
 * The grid's "Centre" box uses the same autocomplete with `areas`: towns, ZIP codes,
 * neighbourhoods and street addresses as well as businesses, biased toward the grid,
 * then locate() for the point (a field mask of just `location`, the cheapest details).
 *
 * Billing: autocomplete requests followed by a details call in the same session
 * token are billed as one session.
 */
const API = "https://places.googleapis.com/v1";
const DETAILS_FIELDS = "id,displayName,formattedAddress,location,rating,userRatingCount,primaryTypeDisplayName,currentOpeningHours.openNow";

/** The workspace's own Places key, or the platform's. */
export const placesKey = (creds: Creds) => creds.places;

export interface Suggestion {
  placeId: string;
  name: string;
  secondary: string;
}

/**
 * `near` biases results toward a point: the visitor (from Cloudflare's request geo) or the grid; otherwise Google guesses from the server's IP.
 * `areas`: any kind of place (towns, ZIP codes, addresses), not only businesses.
 */
export async function autocomplete(key: string, input: string, sessionToken?: string, near?: { lat: number; lng: number }, areas = false): Promise<Suggestion[]> {
  const res = await fetch(`${API}/places:autocomplete`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key },
    body: JSON.stringify({ input, includedRegionCodes: ["us"], ...(areas ? {} : { includedPrimaryTypes: ["establishment"] }),
      ...(near ? { locationBias: { circle: { center: { latitude: near.lat, longitude: near.lng }, radius: 50000 } } } : {}),
      ...(sessionToken ? { sessionToken } : {}),
    }),
  });
  const j = (await res.json()) as {
    error?: { message?: string };
    suggestions?: { placePrediction?: { placeId: string; text?: { text?: string }; structuredFormat?: { mainText?: { text?: string }; secondaryText?: { text?: string } } } }[];
  };
  if (!res.ok || j.error) throw new Error(j.error?.message ?? `Places autocomplete failed (${res.status})`);
  return (j.suggestions ?? [])
    .map((s) => s.placePrediction)
    .filter((p): p is NonNullable<typeof p> => !!p?.placeId)
    .map((p) => ({
      placeId: p.placeId,
      name: p.structuredFormat?.mainText?.text ?? p.text?.text ?? "",
      secondary: p.structuredFormat?.secondaryText?.text ?? "",
    }));
}

/** Where a place is, for centring a grid on it. Null when Google has no point for it. */
export async function locate(key: string, placeId: string, sessionToken?: string): Promise<{ lat: number; lng: number } | null> {
  const qs = sessionToken ? `?sessionToken=${encodeURIComponent(sessionToken)}` : "";
  const res = await fetch(`${API}/places/${encodeURIComponent(placeId)}${qs}`, { headers: { "X-Goog-Api-Key": key, "X-Goog-FieldMask": "location" } });
  if (res.status === 404) return null;
  const j = (await res.json()) as { error?: { message?: string }; location?: { latitude?: number; longitude?: number } };
  if (!res.ok || j.error) throw new Error(j.error?.message ?? `Places details failed (${res.status})`);
  const lat = j.location?.latitude;
  const lng = j.location?.longitude;
  return Number.isFinite(lat) && Number.isFinite(lng) ? { lat: lat!, lng: lng! } : null;
}

/** A Business, or one without lat/lng (service-area business) for the caller to resolve. */
export async function details(key: string, placeId: string, sessionToken?: string): Promise<(Omit<Business, "lat" | "lng"> & Partial<Pick<Business, "lat" | "lng">>) | null> {
  const qs = sessionToken ? `?sessionToken=${encodeURIComponent(sessionToken)}` : "";
  const res = await fetch(`${API}/places/${encodeURIComponent(placeId)}${qs}`, {
    headers: { "X-Goog-Api-Key": key, "X-Goog-FieldMask": DETAILS_FIELDS },
  });
  if (res.status === 404) return null;
  const j = (await res.json()) as {
    error?: { message?: string };
    id?: string;
    displayName?: { text?: string };
    formattedAddress?: string;
    location?: { latitude?: number; longitude?: number };
    rating?: number;
    userRatingCount?: number;
    primaryTypeDisplayName?: { text?: string };
    currentOpeningHours?: { openNow?: boolean };
  };
  if (!res.ok || j.error) throw new Error(j.error?.message ?? `Places details failed (${res.status})`);
  return {
    id: j.id ?? placeId,
    placeId: j.id ?? placeId,
    name: j.displayName?.text ?? "Unknown",
    address: j.formattedAddress ?? "Service-area business",
    rating: j.rating,
    reviews: j.userRatingCount,
    category: j.primaryTypeDisplayName?.text,
    openNow: j.currentOpeningHours?.openNow ?? null,
    lat: j.location?.latitude,
    lng: j.location?.longitude,
  };
}
