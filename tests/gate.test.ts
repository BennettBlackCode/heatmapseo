import assert from "node:assert/strict";
import { test } from "node:test";
import { gate, robotsTxt } from "../lib/server/gate";

const PASSWORD = "correct horse";
const KEY = `ol_${"A".repeat(43)}`;
const basic = (password: string) => `Basic ${btoa(`anyone:${password}`)}`;
const req = (path: string, init: RequestInit = {}) => new Request(`https://heatmapseo.test${path}`, init);
const status = (door: ReturnType<typeof gate>) => (door instanceof Response ? door.status : door);
const SESSION = { Cookie: "theme=dark; heatmapseo.session_token=abc.def" };

test("the site needs the password when one is set, and a session either way", () => {
  assert.equal(status(gate(req("/", { headers: SESSION }), PASSWORD)), 401);
  assert.equal(status(gate(req("/api/settings", { headers: SESSION }), PASSWORD)), 401);
  assert.equal(status(gate(req("/", { headers: { Authorization: basic("wrong"), ...SESSION } }), PASSWORD)), 401);
  assert.equal(status(gate(req("/", { headers: { Authorization: basic(PASSWORD), ...SESSION } }), PASSWORD)), "site");
  assert.equal(status(gate(req("/", { headers: SESSION }), "")), "site", "no password set: the session is enough");
});

test("no session: pages go to /sign-in, the API answers 401", () => {
  const page = gate(req("/tools/geogrid?x=1"), "") as Response;
  assert.equal(page.status, 302);
  assert.equal(page.headers.get("Location"), `/sign-in?next=${encodeURIComponent("/tools/geogrid?x=1")}`);
  assert.equal((gate(req("/"), "") as Response).headers.get("Location"), "/sign-in");
  assert.equal(status(gate(req("/api/geogrid/scans"), "")), 401);
  assert.equal(status(gate(req("/", { headers: { Cookie: "__Secure-heatmapseo.session_token=abc" } }), "")), "site", "the https cookie name counts");
  assert.equal(status(gate(req("/", { headers: { Cookie: "heatmapseo.session_token=" } }), "")), 302, "an empty cookie doesn't");
  assert.equal(status(gate(req("/", { headers: { Cookie: "xheatmapseo.session_token=abc" } }), "")), 302, "nor a lookalike");
});

test("the way in is open without a session (behind the site password when set)", () => {
  for (const path of ["/sign-in", "/sign-up", "/forgot-password", "/reset-password", "/accept-invite/abc123", "/api/auth/sign-in/email", "/api/auth/callback/google", "/_next/static/x.js", "/skills/heatmapseo/SKILL.md"]) {
    assert.equal(status(gate(req(path, { method: "POST" }), "")), "auth", path);
    assert.equal(status(gate(req(path), PASSWORD)), 401, `${path} with a site password`);
    assert.equal(status(gate(req(path, { headers: { Authorization: basic(PASSWORD) } }), PASSWORD)), "auth", `${path} with the password`);
  }
  for (const path of ["/sign-in/../settings", "/sign-inx", "/api/authx", "/accept-invite/a/b"]) assert.notEqual(status(gate(req(path), "")), "auth", path);
});

test("an API key in the header opens the clients REST API, and only that", () => {
  const bearer = { Authorization: `Bearer ${KEY}` };
  for (const path of ["/api/clients", "/api/clients/ChIJabc", "/api/clients/ChIJabc/portal"]) assert.equal(status(gate(req(path, { method: "POST", headers: bearer }), PASSWORD)), "api", path);
  assert.equal(status(gate(req(`/api/clients?key=${KEY}`), PASSWORD)), 401, "never a key in the URL");
  assert.equal(status(gate(req("/api/clients", { headers: { Authorization: "Bearer nope" } }), "")), 401, "not key-shaped");
  assert.equal(status(gate(req("/api/clientsx", { headers: bearer }), "")), 401);
  assert.equal(status(gate(req("/api/portal-domain", { method: "PUT", headers: bearer }), PASSWORD)), "api");
  assert.equal(status(gate(req("/api/portal-domainx", { headers: bearer }), "")), 401);
});

test("a scan's heatmap image opens with an API key in the header, or a session, and nothing else", () => {
  const bearer = { Authorization: `Bearer ${KEY}` };
  assert.equal(status(gate(req("/api/geogrid/scans/abc_123-x/heatmap.png", { headers: bearer }), PASSWORD)), "api");
  assert.equal(status(gate(req("/api/geogrid/scans/abc/heatmap.png", { headers: SESSION }), "")), "site", "a session: the route checks it");
  assert.equal(status(gate(req("/api/geogrid/scans/abc/heatmap.png"), "")), 401, "no credentials");
  assert.equal(status(gate(req(`/api/geogrid/scans/abc/heatmap.png?key=${KEY}`), "")), 401, "never a key in the URL");
  for (const path of ["/api/geogrid/scans/abc", "/api/geogrid/scans/abc/share", "/api/geogrid/scans/abc/heatmap.pngx", "/api/geogrid/scans/a/b/heatmap.png"]) assert.equal(status(gate(req(path, { headers: bearer }), "")), 401, path);
});

test("an API key is not a login: it opens /mcp and nothing else", () => {
  const bearer = { Authorization: `Bearer ${KEY}` };
  assert.equal(status(gate(req("/api/settings", { headers: bearer }), "")), 401, "no password set: still not a session");
  assert.equal(status(gate(req("/", { headers: bearer }), PASSWORD)), 401);
  assert.equal(status(gate(req("/api/settings", { headers: bearer }), PASSWORD)), 401);
  assert.equal(status(gate(req("/api/settings/api-keys", { method: "POST", headers: bearer }), PASSWORD)), 401);
  assert.equal(status(gate(req(`/api/geogrid/scans?key=${KEY}`), PASSWORD)), 401);
});

test("/mcp takes a key-shaped bearer, without the password", () => {
  assert.equal(status(gate(req("/mcp", { method: "POST", headers: { Authorization: `Bearer ${KEY}` } }), PASSWORD)), "mcp");
  assert.equal(status(gate(req(`/mcp?key=${KEY}`, { method: "POST" }), PASSWORD)), "mcp");
  assert.equal(status(gate(req("/mcp", { method: "OPTIONS" }), PASSWORD)), "mcp", "a preflight carries no credentials");
});

test("/mcp lets a POST with no credentials at all through to the route, which only lists the tools for it", () => {
  for (const password of [PASSWORD, ""]) assert.equal(status(gate(req("/mcp", { method: "POST" }), password)), "mcp");
});

test("/mcp rejects everything else, password or not", () => {
  for (const password of [PASSWORD, ""]) {
    assert.equal(status(gate(req("/mcp"), password)), 401, "GET with no credentials");
    assert.equal(status(gate(req("/mcp", { method: "DELETE" }), password)), 401, "DELETE with no credentials");
    assert.equal(status(gate(req("/mcp", { method: "POST", headers: { Authorization: basic(PASSWORD) } }), password)), 401, "the site password does not open /mcp");
    assert.equal(status(gate(req("/mcp", { method: "POST", headers: { Authorization: "Bearer nope" } }), password)), 401, "not key-shaped");
    assert.equal(status(gate(req("/mcp", { method: "POST", headers: { Authorization: `Bearer ${KEY}x` } }), password)), 401, "too long");
    assert.equal(status(gate(req("/mcp?key=ol_short", { method: "POST" }), password)), 401);
  }
  const denied = gate(req("/mcp", { method: "POST", headers: { Authorization: "Bearer nope" } }), PASSWORD) as Response;
  assert.match(denied.headers.get("WWW-Authenticate") ?? "", /^Bearer/, "asks for a bearer key, not the password");
});

test("only the exact /mcp path is treated as MCP", () => {
  const bearer = { Authorization: `Bearer ${KEY}` };
  for (const path of ["/mcp/", "/mcp/anything", "/mcpx", "/api/mcp", "/MCP"]) assert.equal(status(gate(req(path, { method: "POST", headers: bearer }), PASSWORD)), 401, path);
});

test("shared scans stay open, read-only", () => {
  const token = "a".repeat(32);
  assert.equal(status(gate(req(`/share/${token}`), PASSWORD)), "share");
  assert.equal(status(gate(req(`/api/share/${token}`), PASSWORD)), "share");
  assert.equal(status(gate(req("/favicon.ico"), PASSWORD)), "favicon");
  assert.equal(status(gate(req(`/share/${token}`, { method: "POST" }), PASSWORD)), 401);
  assert.equal(status(gate(req("/share/short"), PASSWORD)), 401);
  assert.equal(status(gate(req(`/share/${token}/heatmap.png`), PASSWORD)), "share", "and the scan's heatmap image");
  assert.equal(status(gate(req(`/share/${token}/heatmap.png`, { method: "HEAD" }), PASSWORD)), "share");
  for (const path of [`/share/${token}/heatmap.png/x`, `/share/${token}/other.png`, `/api/share/${token}/heatmap.png`, "/share/short/heatmap.png"]) assert.equal(status(gate(req(path), PASSWORD)), 401, path);
});

test("privacy and terms are open to anyone, password or not, but only for reading", () => {
  for (const p of ["/privacy", "/terms", "/terms/"]) assert.equal(status(gate(req(p), PASSWORD)), "legal");
  assert.equal(status(gate(req("/api/email/unsubscribe?u=1&k=tips&s=x"), PASSWORD)), "legal", "the signed unsubscribe link needs no session");
  assert.notEqual(status(gate(req("/api/email/unsubscribe/other"), PASSWORD)), "legal");
  assert.notEqual(status(gate(req("/privacy", { method: "POST" }), PASSWORD)), "legal");
  assert.notEqual(status(gate(req("/privacy-x"), PASSWORD)), "legal");
});

/** Whether robots.txt lets a crawler fetch `path`, the way Google reads it: the longest matching rule wins, Allow on a tie. */
function crawlable(robots: string, path: string): boolean {
  let best = { length: -1, allow: true };
  for (const line of robots.split("\n")) {
    const rule = /^(Allow|Disallow):\s*(\S*)/i.exec(line);
    if (!rule || !rule[2] || !path.startsWith(rule[2])) continue;
    const allow = rule[1].toLowerCase() === "allow";
    if (rule[2].length > best.length || (rule[2].length === best.length && allow)) best = { length: rule[2].length, allow };
  }
  return best.allow;
}

test("robots.txt keeps crawlers off the app but lets them see the noindex on pages anyone can open", async () => {
  const token = "a".repeat(32);
  const res = robotsTxt(req("/robots.txt"), null)!;
  assert.equal(res.status, 200);
  assert.match(res.headers.get("Content-Type") ?? "", /^text\/plain/);
  const robots = await res.text();
  assert.match(robots, /^User-agent: \*$/m);

  // Each of these opens without a session, so a search engine may have it: it has to be able to read the noindex.
  for (const path of ["/sign-in", "/sign-up?next=%2F", "/forgot-password", "/reset-password?token=x", "/accept-invite/abc", `/share/${token}`, "/privacy", "/terms", "/skills/heatmapseo/SKILL.md"]) {
    assert.ok(crawlable(robots, path), `${path} is fetchable`);
    assert.ok(!(gate(req(path), "") instanceof Response), `${path} is open without a session`);
  }
  // The rest of the app is behind sign-in. A GET on an unsubscribe link changes something, so no crawler may follow one.
  for (const path of ["/", "/tools/geogrid", "/settings", "/upgrade", "/admin", "/mcp", `/api/share/${token}`, "/api/email/unsubscribe?u=1&k=tips&s=x", "/api/auth/get-session", "/_next/static/x.js"]) {
    assert.ok(!crawlable(robots, path), `${path} is blocked`);
  }
});

test("robots.txt is the same on every host unless portal domains are on, and a portal domain lets crawlers see its noindex pages", async () => {
  const at = (url: string, appHosts: string[] | null) => robotsTxt(new Request(url), appHosts)!.text();
  const app = await at("https://app.example.test/robots.txt", null);
  assert.equal(await at("https://seo.agency.test/robots.txt", null), app, "no portal domains: a self-host on its own domain is the app");
  const hosts = ["app.example.test"];
  assert.equal(await at("https://app.example.test/robots.txt", hosts), app);
  assert.equal(await at("https://heatmapseo.someone.workers.dev/robots.txt", hosts), app);
  const portal = await at("https://reports.agency.test/robots.txt", hosts);
  assert.notEqual(portal, app);
  for (const path of [`/${"a".repeat(32)}`, `/share/${"a".repeat(32)}`, "/"]) assert.ok(crawlable(portal, path), `${path} on a portal domain`);
});

test("robots.txt answers only GET and HEAD on its own path", async () => {
  const head = robotsTxt(req("/robots.txt", { method: "HEAD" }), null)!;
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
  for (const r of [req("/robots.txt", { method: "POST" }), req("/robots.txt/"), req("/robots.txtx"), req("/x/robots.txt")]) assert.equal(robotsTxt(r, null), null, r.url);
});
