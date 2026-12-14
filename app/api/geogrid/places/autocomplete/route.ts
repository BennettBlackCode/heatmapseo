import { getCloudflareContext } from "@opennextjs/cloudflare";
import { autocomplete, placesKey } from "@/tools/geogrid/places";
import { apiWorkspace } from "@/lib/server/workspace";

/** The visitor's rough location from Cloudflare, to bias suggestions toward them. */
function visitorLocation(request: Request): { lat: number; lng: number } | undefined {
  let cf: { latitude?: string; longitude?: string } | undefined = (request as Request & { cf?: typeof cf }).cf;
  if (!cf?.latitude) {
    try {
      cf = getCloudflareContext().cf as typeof cf;
    } catch {}
  }
  const lat = Number(cf?.latitude);
  const lng = Number(cf?.longitude);
  return cf?.latitude && Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : undefined;
}

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const key = placesKey(ws.creds);
  if (!key) return Response.json({ enabled: false, suggestions: [] });
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? "").trim().slice(0, 200);
  if (q.length < 2) return Response.json({ enabled: true, suggestions: [] });
  // kind=area: the grid's Centre box, which takes towns, ZIP codes and addresses, biased toward the grid (`near=lat,lng`).
  const areas = url.searchParams.get("kind") === "area";
  const [lat, lng] = (url.searchParams.get("near") ?? "").split(",").map(Number);
  const near = Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && url.searchParams.has("near") ? { lat, lng } : visitorLocation(request);
  try {
    return Response.json({ enabled: true, suggestions: await autocomplete(key, q, url.searchParams.get("s") ?? undefined, near, areas) });
  } catch (e) {
    return Response.json({ enabled: true, suggestions: [], error: e instanceof Error ? e.message : "Autocomplete failed" }, { status: 502 });
  }
}
