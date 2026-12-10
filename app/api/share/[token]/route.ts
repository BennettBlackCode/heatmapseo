import { getDb, json, SHARE_TOKEN } from "@/lib/server/db";
import { PORTAL_HOST_HEADER } from "@/lib/server/gate";
import { domainOwner } from "@/lib/server/portal-domains";
import { rulesFor } from "@/lib/server/entitlements";
import { prospectBundle } from "@/lib/server/prospects";
import { businessScans, sharedRecord } from "@/lib/server/share";
import { orgPlan } from "@/lib/server/tenant";
import { readPortal } from "@/lib/server/portal";
import type { CitationRun } from "@/tools/citations/types";
import type { Audit } from "@/tools/gbp-audit/types";
import type { Prospect } from "@/tools/prospects/types";
import type { ReviewRun } from "@/tools/reviews/types";
import type { Scan } from "@/tools/geogrid/types";

export const dynamic = "force-dynamic";

const robots = { "X-Robots-Tag": "noindex, nofollow" };

/**
 * The one public data route. It returns exactly the scan (or a business's latest scan
 * per keyword), GBP audit, citation check,
 * reviews run or prospect report (with its own scans and audit) this token belongs
 * to and nothing else: no other scans or audits, no business list, no ids, and
 * none of the internal fields (cost, run id, schedule, workspace). `badge` is true
 * when the link's workspace is on the free plan ("Made with HeatmapSEO").
 *
 * This path needs no sign-in (see custom-worker.ts), so the token is the only
 * credential: 192 random bits, looked up through a unique index.
 */
export async function GET(req: Request, ctx: RouteContext<"/api/share/[token]">) {
  const { token } = await ctx.params;
  const notFound = () => json({ error: "This link is off or doesn't exist" }, 404, robots);
  if (!SHARE_TOKEN.test(token)) return notFound();

  const db = await getDb();
  const found = db ? await sharedRecord(db, token) : null;
  if (!db || !found) return notFound();
  // On an agency's own domain, only that agency's links, and never the free badge.
  const portalHost = req.headers.get(PORTAL_HOST_HEADER);
  if (portalHost && (await domainOwner(db, portalHost)) !== found.orgId) return notFound();
  const badge = portalHost ? false : rulesFor(await orgPlan(db, found.orgId).catch(() => "free" as const)).badge;

  const strip = (scan: Scan, id: string): Scan => ({ ...scan, id, runId: "shared", cost: 0, costSource: undefined, schedule: "once", shareToken: undefined });
  switch (found.kind) {
    case "scan":
      return json({ scan: strip(JSON.parse(found.data) as Scan, "shared"), badge }, 200, robots);
    case "business": {
      // The client's portal switches: off, Heatmaps off or a hidden keyword leave the scans out.
      const portal = await readPortal(db, found.orgId, found.data);
      if (!portal.on || !portal.sections.heatmaps) return notFound();
      const scans = (await businessScans(db, found.orgId, found.data)).filter((s) => !portal.hiddenKeywords.includes(s.keyword));
      if (!scans.length) return notFound();
      return json({ scans: scans.map((s, i) => strip(s, `shared-${i}`)), badge }, 200, robots);
    }
    case "audit": {
      const audit = JSON.parse(found.data) as Audit;
      const shared: Audit = { ...audit, id: "shared", cost: 0, costLines: [], notes: [], shareToken: undefined };
      return json({ audit: shared, badge }, 200, robots);
    }
    case "prospect": {
      const prospect = { ...(JSON.parse(found.data) as Prospect), shareToken: token };
      return json({ ...(await prospectBundle(db, found.orgId, prospect, true)), badge }, 200, robots);
    }
    case "reviews": {
      const run = JSON.parse(found.data) as ReviewRun;
      const shared: ReviewRun = { ...run, id: "shared", cost: 0, estimate: 0, notes: [], shareToken: undefined, contenders: run.contenders.map((c) => ({ ...c, taskId: undefined, cost: undefined })) };
      return json({ reviews: shared, badge }, 200, robots);
    }
    case "citations": {
      const run = JSON.parse(found.data) as CitationRun;
      const shared: CitationRun = { ...run, id: "shared", cost: 0, costLines: [], estimate: 0, notes: [], searches: [], shareToken: undefined };
      return json({ citations: shared, badge }, 200, robots);
    }
  }
}
