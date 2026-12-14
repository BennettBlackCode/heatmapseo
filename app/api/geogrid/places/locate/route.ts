import { locate, placesKey } from "@/tools/geogrid/places";
import { apiWorkspace } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

/** Where a place from the Centre box's suggestions is: `{ lat, lng }` to move the grid to. */
export async function GET(request: Request) {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const key = placesKey(ws.creds);
  const url = new URL(request.url);
  const id = (url.searchParams.get("id") ?? "").trim();
  if (!key || !/^[\w-]{10,}$/.test(id)) return Response.json({ error: "Bad request" }, { status: 400 });
  try {
    const at = await locate(key, id, url.searchParams.get("s") ?? undefined);
    if (!at) return Response.json({ error: "Google has no location for that place. Try a town or ZIP code." }, { status: 404 });
    return Response.json(at);
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Lookup failed" }, { status: 502 });
  }
}
