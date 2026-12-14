import "./hosted.ts";
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { applySubscription } from "../lib/server/billing";
import { PORTAL_HOST_HEADER, portalAppHosts, portalHostRequest } from "../lib/server/gate";
import { cleanHostname, DomainInputError, domainOwner, getDomain, liveDomain, removeDomain, setDomain } from "../lib/server/portal-domains";
import { memoryDb } from "./d1.mjs";

const ENV = { CF_SAAS_TOKEN: "t", CF_SAAS_ZONE_ID: "zone", CF_SAAS_CNAME_TARGET: "portals.heatmapseo.com", CF_SAAS_WORKER: "heatmapseo" };
const TOKEN = "A".repeat(32);
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

async function org(db: ReturnType<typeof memoryDb>, id: string, addon: boolean) {
  await db.prepare(`INSERT INTO organization (id, name, slug, "createdAt", plan, scans_used, portal_domain_addon) VALUES (?1, ?1, ?1, ?2, 'pro', 0, ?3)`).bind(id, new Date().toISOString(), addon ? 1 : 0).run();
}

/** A stand-in for Cloudflare's API: custom hostnames and Worker routes, with what each call did. */
function fakeCloudflare() {
  const calls: string[] = [];
  const hosts = new Map<string, { id: string; hostname: string; status: string; ssl: { status: string }; verification_errors?: string[] }>();
  let n = 0;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    const path = url.pathname.replace("/client/v4/zones/zone", "");
    calls.push(`${method} ${path}`);
    const ok = (result: unknown) => new Response(JSON.stringify({ success: true, result }), { status: 200 });
    if (method === "POST" && path === "/custom_hostnames") {
      const { hostname } = JSON.parse(String(init?.body));
      const h = { id: `h${++n}`, hostname, status: "pending", ssl: { status: "pending_validation" }, verification_errors: ["custom hostname does not CNAME to this zone."] };
      hosts.set(h.id, h);
      return ok(h);
    }
    if (method === "POST" && path === "/workers/routes") return ok({ id: `r${++n}` });
    const id = path.split("/")[2];
    if (path.startsWith("/custom_hostnames/") && method === "GET") return hosts.has(id) ? ok(hosts.get(id)) : new Response(JSON.stringify({ success: false, errors: [{ message: "not found" }] }), { status: 404 });
    if (method === "DELETE") {
      hosts.delete(id);
      return ok({ id });
    }
    return ok({});
  }) as typeof fetch;
  return { calls, hosts };
}

test("domains: a subdomain the agency owns, cleaned up", () => {
  assert.equal(cleanHostname(" https://Reports.Agency.com/x?y "), "reports.agency.com");
  assert.equal(cleanHostname("reports.agency.co.uk."), "reports.agency.co.uk");
  for (const bad of ["agency.com", "reports", "re ports.agency.com", "-x.agency.com", "app.heatmapseo.com", "x.workers.dev", "1.2.3.4", 42]) assert.throws(() => cleanHostname(bad), DomainInputError, String(bad));
});

test("domains: set needs the add-on, waits for DNS, goes live, then links and ownership follow", async () => {
  const db = memoryDb();
  await org(db, "o1", false);
  await org(db, "o2", true);
  const cf = fakeCloudflare();
  await assert.rejects(setDomain(db, ENV, "o1", "reports.agency.com"), /add-on/);

  await db.prepare("UPDATE organization SET portal_domain_addon = 1 WHERE id = 'o1'").run();
  const d = await setDomain(db, ENV, "o1", "Reports.Agency.com");
  assert.equal(d.hostname, "reports.agency.com");
  assert.equal(d.status, "pending");
  assert.match(d.detail ?? "", /CNAME reports\.agency\.com → portals\.heatmapseo\.com/);
  assert.deepEqual(d.dns, { type: "CNAME", name: "reports.agency.com", target: "portals.heatmapseo.com" });
  assert.deepEqual(cf.calls, ["POST /custom_hostnames", "POST /workers/routes"]);
  assert.equal(await liveDomain(db, "o1"), null, "not live yet");
  await assert.rejects(setDomain(db, ENV, "o2", "reports.agency.com"), /another workspace/);

  for (const h of cf.hosts.values()) Object.assign(h, { status: "active", ssl: { status: "active" }, verification_errors: [] });
  assert.equal((await getDomain(db, ENV, "o1"))?.status, "active");
  assert.equal(await liveDomain(db, "o1"), "reports.agency.com");
  assert.equal(await domainOwner(db, "REPORTS.agency.com"), "o1");

  await db.prepare("UPDATE organization SET portal_domain_addon = 0 WHERE id = 'o1'").run();
  assert.equal(await liveDomain(db, "o1"), null, "the add-on off takes the links back");
  assert.equal(await domainOwner(db, "reports.agency.com"), null, "and stops serving portals there");
  await db.prepare("UPDATE organization SET portal_domain_addon = 1 WHERE id = 'o1'").run();

  cf.calls.length = 0;
  const moved = await setDomain(db, ENV, "o1", "clients.agency.com");
  assert.equal(moved.hostname, "clients.agency.com");
  assert.deepEqual(cf.calls, ["POST /custom_hostnames", "POST /workers/routes", "DELETE /workers/routes/r2", "DELETE /custom_hostnames/h1"], "the old domain is taken off Cloudflare");

  await removeDomain(db, ENV, "o1");
  assert.equal(await getDomain(db, ENV, "o1"), null);
  assert.equal(cf.hosts.size, 0);
});

test("a portal domain serves client portals only", () => {
  const apps = ["app.heatmapseo.com"];
  assert.equal(portalHostRequest(new Request("https://app.heatmapseo.com/clients"), apps), null, "the app itself");
  assert.equal(portalHostRequest(new Request("https://heatmapseo.fancy.workers.dev/"), apps), null);

  const page = portalHostRequest(new Request(`https://reports.agency.com/${TOKEN}`, { headers: { Cookie: "a=b", [PORTAL_HOST_HEADER]: "evil.com" } }), apps) as Request;
  assert.equal(new URL(page.url).pathname, `/share/${TOKEN}`);
  assert.equal(page.headers.get(PORTAL_HOST_HEADER), "reports.agency.com", "set by us, not the caller");
  assert.equal(page.headers.get("Cookie"), null);
  assert.equal(new URL((portalHostRequest(new Request(`https://reports.agency.com/share/${TOKEN}`), apps) as Request).url).pathname, `/share/${TOKEN}`);
  assert.equal(new URL((portalHostRequest(new Request(`https://reports.agency.com/api/share/${TOKEN}`), apps) as Request).url).pathname, `/api/share/${TOKEN}`);
  assert.ok(portalHostRequest(new Request("https://reports.agency.com/_next/static/x.js"), apps) instanceof Request);
  for (const path of [`/${TOKEN}/heatmap.png`, `/share/${TOKEN}/heatmap.png`]) {
    const image = portalHostRequest(new Request(`https://reports.agency.com${path}`, { headers: { Cookie: "a=b" } }), apps) as Request;
    assert.equal(new URL(image.url).pathname, `/share/${TOKEN}/heatmap.png`, path);
    assert.equal(image.headers.get(PORTAL_HOST_HEADER), "reports.agency.com");
    assert.equal(image.headers.get("Cookie"), null);
  }

  for (const path of ["/", "/clients", "/sign-in", "/api/clients", "/settings", `/${TOKEN}x`, "/mcp", "/api/geogrid/scans/abc/heatmap.png", `/${TOKEN}/heatmap.pngx`]) {
    const r = portalHostRequest(new Request(`https://reports.agency.com${path}`), apps);
    assert.ok(r instanceof Response && r.status === 404, path);
  }
  const post = portalHostRequest(new Request(`https://reports.agency.com/${TOKEN}`, { method: "POST" }), apps);
  assert.ok(post instanceof Response && post.status === 405);
});

test("portal domains are only routed when Cloudflare for SaaS is set up", () => {
  assert.deepEqual(portalAppHosts({ BETTER_AUTH_URL: "https://app.heatmapseo.com", CF_SAAS_ZONE_ID: "zone" }), ["app.heatmapseo.com"], "the hosted app");
  // A self-host without portal domains serves the whole app on any host it is reached on.
  assert.equal(portalAppHosts({ BETTER_AUTH_URL: "https://seo.agency.com" }), null);
  assert.equal(portalAppHosts({ BETTER_AUTH_URL: "https://seo.agency.com", CF_SAAS_ZONE_ID: " " }), null);
  assert.equal(portalAppHosts({ CF_SAAS_ZONE_ID: "zone" }), null, "the app's host isn't known");
  assert.equal(portalAppHosts({ BETTER_AUTH_URL: "not a url", CF_SAAS_ZONE_ID: "zone" }), null);
  assert.equal(portalAppHosts({}), null);
});

test("billing: the add-on follows its subscription item", async () => {
  const db = memoryDb();
  await org(db, "o1", false);
  const env = { STRIPE_PRICE_PRO: "price_pro", STRIPE_PRICE_PORTAL_DOMAIN: "price_domain" };
  const flag = async () => (await db.prepare("SELECT portal_domain_addon AS a FROM organization WHERE id = 'o1'").first<{ a: number }>())?.a;
  const sub = (status: string, prices: string[]) => ({ id: "sub_1", customer: "cus_1", status, metadata: { org_id: "o1" }, items: { data: prices.map((p, i) => ({ id: `si_${i}`, current_period_end: 1_800_000_000, price: { id: p } })) } });
  await applySubscription(env, db, sub("active", ["price_pro"]));
  assert.equal(await flag(), 0);
  await applySubscription(env, db, sub("active", ["price_pro", "price_domain"]));
  assert.equal(await flag(), 1);
  await applySubscription(env, db, sub("canceled", ["price_pro", "price_domain"]));
  assert.equal(await flag(), 0, "a cancelled subscription ends the add-on too");
});
