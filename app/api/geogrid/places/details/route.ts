import { details, placesKey } from "@/tools/geogrid/places";
import { getProvider } from "@/tools/geogrid/providers";
import type { Business } from "@/tools/geogrid/types";
import { apiWorkspace } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const key = placesKey(ws.creds);
  const url = new URL(request.url);
  const id = (url.searchParams.get("id") ?? "").trim();
  if (!key || !/^[\w-]{10,}$/.test(id)) return Response.json({ error: "Bad request" }, { status: 400 });
  try {
    const place = await details(key, id, url.searchParams.get("s") ?? undefined);
    if (!place) return Response.json({ error: "Place not found" }, { status: 404 });
    if (place.lat !== undefined && place.lng !== undefined) return Response.json({ business: place as Business });
    // Service-area business: Google hides its location, the Maps listing data has it.
    const [fromProvider] = await getProvider(ws.creds).searchBusinesses(id);
    if (!fromProvider) return Response.json({ error: "This business has no public location. Paste its Google Maps link or the coordinates to centre on." }, { status: 422 });
    return Response.json({ business: { ...fromProvider, ...stripUndefined(place), lat: fromProvider.lat, lng: fromProvider.lng, address: fromProvider.address || place.address } satisfies Business });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Lookup failed" }, { status: 502 });
  }
}

function stripUndefined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null)) as Partial<T>;
}
