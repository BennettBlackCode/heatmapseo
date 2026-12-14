import type { Metadata } from "next";
import { headers } from "next/headers";
import { BrandingProvider } from "@/components/branding/brand";
import { MadeWithBadge } from "@/components/branding/made-with";
import { ShareView } from "@/components/geogrid/share-view";
import { ClientPortal } from "@/components/portal/client-portal";
import { PortalOff } from "@/components/portal/portal-off";
import { SharedProspect } from "@/components/prospects/shared-prospect";
import { EMPTY_BRANDING } from "@/lib/branding/types";
import { readBranding } from "@/lib/server/branding";
import { getDb, SHARE_TOKEN } from "@/lib/server/db";
import { can, rulesFor } from "@/lib/server/entitlements";
import { getClient } from "@/lib/server/clients";
import { loadPortal, readPortal } from "@/lib/server/portal";
import { PORTAL_HOST_HEADER } from "@/lib/server/gate";
import { domainOwner } from "@/lib/server/portal-domains";
import { sharedRecord } from "@/lib/server/share";
import { orgPlan } from "@/lib/server/tenant";

export const dynamic = "force-dynamic";

// A shared scan or audit is for whoever holds the link. Keep it out of search engines.
const PRIVATE: Metadata = {
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  referrer: "no-referrer",
};

/**
 * The record behind the link, its workspace's branding, and whether it carries the free plan's badge.
 * On an agency's own domain (white-label add-on) only that agency's links open, with no HeatmapSEO name.
 */
async function load(token: string) {
  const db = await getDb();
  const portalHost = (await headers()).get(PORTAL_HOST_HEADER);
  let found = db && SHARE_TOKEN.test(token) ? await sharedRecord(db, token) : null;
  if (db && found && portalHost && (await domainOwner(db, portalHost)) !== found.orgId) found = null;
  if (!db || !found) return { found: null, branding: EMPTY_BRANDING, badge: false, whiteLabel: false };
  if (portalHost) return { found, branding: { ...(await readBranding(db, found.orgId)), hideBranding: true }, badge: false, whiteLabel: true };
  const plan = await orgPlan(db, found.orgId).catch(() => "free" as const);
  const branding = can(plan, "branding") ? await readBranding(db, found.orgId) : EMPTY_BRANDING;
  return { found, branding, badge: rulesFor(plan).badge, whiteLabel: false };
}

export async function generateMetadata(props: PageProps<"/share/[token]">): Promise<Metadata> {
  const { token } = await props.params;
  const { found, branding } = await load(token);
  const title = branding.name ? `Local SEO report · ${branding.name}` : "Local SEO report";
  if (found?.kind !== "scan") return { ...PRIVATE, title };
  // A scan's link previews as its heatmap (./heatmap.png) where it's pasted: chats, email, social.
  const h = await headers();
  const host = h.get("host");
  if (!host) return { ...PRIVATE, title };
  const image = { url: `${h.get("x-forwarded-proto") === "http" ? "http" : "https"}://${host}/share/${token}/heatmap.png`, width: 1200, height: 1280, alt: "Local ranking heatmap" };
  return { ...PRIVATE, title, openGraph: { title, type: "website", images: [image] }, twitter: { card: "summary_large_image", title, images: [image.url] } };
}

/**
 * Every share link lands here. The workspace's branding (Settings → Whitelabel)
 * is read on the server and handed to the page, so the public view needs no
 * call to anything behind sign-in. Links from a free workspace carry a
 * "Made with HeatmapSEO" badge. A business link is the client portal: rendered
 * here on the server, as the client's Settings tab says (off, sections, keywords).
 */
export default async function SharePage(props: PageProps<"/share/[token]">) {
  const { token } = await props.params;
  const { found, branding, badge, whiteLabel } = await load(token);
  const db = found?.kind === "business" ? await getDb() : null;
  if (found?.kind === "business" && db) {
    // A business link is the client's portal, built here on the server from that one business's results.
    const settings = await readPortal(db, found.orgId, found.data);
    if (!settings.on) return <PortalOff />;
    const client = await getClient(db, found.orgId, found.data).catch(() => null);
    const data = await loadPortal(db, found.orgId, client?.business ?? null, found.data, settings);
    return (
      <BrandingProvider value={branding}>
        <ClientPortal data={data} credit={!whiteLabel && (badge || !branding.hideBranding)} />
      </BrandingProvider>
    );
  }
  return (
    <BrandingProvider value={branding}>
      {found?.kind === "prospect" ? <SharedProspect token={token} /> : <ShareView token={token} />}
      {badge && <MadeWithBadge />}
    </BrandingProvider>
  );
}
