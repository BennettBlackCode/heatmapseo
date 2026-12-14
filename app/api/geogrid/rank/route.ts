import { getSettingsDb } from "@/lib/server/app-settings";
import { SCAN_ID } from "@/lib/server/db";
import { capMessage, charge, monthKey, readBudget } from "@/lib/server/spend";
import { depthFor, estimateCost } from "@/tools/geogrid/grid";
import { getProvider } from "@/tools/geogrid/providers";
import { DEFAULT_ZOOM, POINTS_PER_REQUEST, type RankRequest } from "@/tools/geogrid/providers/provider";
import { INSTANT_NEEDS_OWN_KEY, instantAllowed } from "@/lib/server/entitlements";
import { apiWorkspace } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

/**
 * Ranks one small batch of grid points.
 *
 * Why batches: DataForSEO's Live endpoint takes one point per HTTP call, and a
 * Cloudflare Worker may only make so many outgoing calls per incoming request
 * (50 subrequests on the free plan, 1,000 by default on paid; 6 open at a time).
 * A 21×21 grid is 441 calls, so a whole scan can't run inside one request.
 * Instead the browser sends POINTS_PER_REQUEST (5) points at a time, one round
 * of calls under the 6-connection cap, and keeps ~20 requests in flight, so
 * ~100 points rank at once. The map fills in as each batch returns. A failed
 * batch only loses its own points, and they can be retried on their own.
 *
 * Money: each batch is checked against the monthly spend cap before it is sent
 * (402 when it would pass it) and what DataForSEO billed is added to the scan's
 * line in the spend ledger. `scanId` in the body says which scan that is.
 */
export async function POST(request: Request) {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  let body: Partial<RankRequest> & { scanId?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: "Body must be JSON" }, { status: 400 });
  }
  const { business, keyword, points } = body;
  if (!business || typeof keyword !== "string" || !keyword.trim() || !Array.isArray(points) || !points.length) {
    return Response.json({ error: "business, keyword and points are required" }, { status: 400 });
  }
  if (points.length > POINTS_PER_REQUEST) {
    return Response.json({ error: `Send at most ${POINTS_PER_REQUEST} points per request` }, { status: 400 });
  }
  if (points.some((p) => !Number.isFinite(p?.lat) || !Number.isFinite(p?.lng) || Math.abs(p.lat) > 90 || Math.abs(p.lng) > 180)) {
    return Response.json({ error: "Every point needs a valid lat and lng" }, { status: 400 });
  }
  const source = body.source === "pack" ? "pack" : "maps";
  // A 3-pack point reads the top 10 at most: one billed page, the same price as a Maps point.
  const depth = depthFor(source, Math.min(100, Math.max(1, Math.round(Number(body.depth) || 20))));
  const zoom = Math.min(21, Math.max(3, Math.round(Number(body.zoom) || DEFAULT_ZOOM)));
  const device = "mobile"; // every scan reads mobile results

  const provider = getProvider(ws.creds);
  // Demo data costs nothing, so there is nothing to cap or record.
  const db = provider.id === "mock" ? null : await getSettingsDb();
  const scanId = typeof body.scanId === "string" && SCAN_ID.test(body.scanId) ? body.scanId : null;
  // Instant points run only on the workspace's own key: never on the platform's, whose scans are
  // counted and run Standard (queued) through POST /api/geogrid/scans. A self-host's key is its own.
  if (db && !instantAllowed(ws.plan, ws.creds.source === "own")) return Response.json({ error: INSTANT_NEEDS_OWN_KEY, upgrade: true }, { status: 403 });
  if (db) {
    const refused = capMessage(await readBudget(db, ws), estimateCost(points.length, 1, depth, "live", source).usd);
    if (refused) return Response.json({ error: refused }, { status: 402 });
  }
  try {
    const results = await provider.rank({ business, keyword: keyword.trim().slice(0, 700), points, depth, zoom, source, device, language: body.language, at: body.at });
    // Sum of what the provider billed for this batch, when it reports it (the demo provider doesn't).
    const costs = results.map((r) => r.cost).filter((c): c is number => typeof c === "number");
    const cost = costs.length ? +costs.reduce((a, b) => a + b, 0).toFixed(6) : undefined;
    await charge(db, ws.id, "geogrid", scanId ?? `browser-${monthKey()}`, cost);
    return Response.json({ provider: provider.id, results, ...(cost !== undefined ? { cost } : {}) });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Scan failed" }, { status: 502 });
  }
}
