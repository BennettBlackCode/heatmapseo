import { getSettingsDb } from "@/lib/server/app-settings";
import { capMessage, charge, LOOKUP_TOOL, lookupUsd, monthKey, readBudget } from "@/lib/server/spend";
import { getProvider } from "@/tools/geogrid/providers";
import { apiWorkspace } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? "").slice(0, 600);
  const lat = Number(url.searchParams.get("lat"));
  const lng = Number(url.searchParams.get("lng"));
  const near = url.searchParams.has("lat") && Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : undefined;
  const provider = getProvider(ws.creds);
  // The real provider bills per lookup, so don't search on every keystroke of a short query.
  if (provider.id !== "mock" && q.trim().length < 3) return Response.json({ provider: provider.id, businesses: [] });
  const usd = provider.id === "mock" ? 0 : lookupUsd(q);
  const db = usd ? await getSettingsDb() : null;
  if (db) {
    const refused = capMessage(await readBudget(db, ws), usd);
    if (refused) return Response.json({ provider: provider.id, businesses: [], error: refused }, { status: 402 });
  }
  try {
    const businesses = await provider.searchBusinesses(q, near);
    await charge(db, ws.id, LOOKUP_TOOL, monthKey(), usd);
    return Response.json({ provider: provider.id, businesses });
  } catch (e) {
    return Response.json({ provider: provider.id, businesses: [], error: e instanceof Error ? e.message : "Search failed" }, { status: 502 });
  }
}
