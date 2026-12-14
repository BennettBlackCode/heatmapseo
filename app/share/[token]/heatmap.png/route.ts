import { getDb, SHARE_TOKEN } from "@/lib/server/db";
import { PORTAL_HOST_HEADER } from "@/lib/server/gate";
import { heatmapPngResponse, sharedHeatmap } from "@/lib/server/heatmap-png";

export const dynamic = "force-dynamic";

const robots = { "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer" };

/**
 * A shared scan's heatmap as a PNG: the image behind the share link, for chats, emails, reports and
 * the share page's preview card. Like the page, the token is the only credential, it opens only a
 * scan's own link, and on an agency's portal domain only that agency's links open, with no
 * HeatmapSEO name (lib/server/heatmap-png.ts sharedHeatmap). Anything else is a plain 404.
 */
export async function GET(req: Request, ctx: RouteContext<"/share/[token]/heatmap.png">) {
  const { token } = await ctx.params;
  const db = SHARE_TOKEN.test(token) ? await getDb() : null;
  const shared = db ? await sharedHeatmap(db, token, req.headers.get(PORTAL_HOST_HEADER)) : null;
  if (!shared) return new Response("This link is off or doesn't exist.", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", ...robots } });
  return heatmapPngResponse(shared.scan, shared.orgId, shared.brand, { origin: new URL(req.url).origin, audience: "public", headers: robots });
}
