import assert from "node:assert/strict";
import { test } from "node:test";
import { gate } from "../lib/server/gate";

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

test("/mcp rejects everything else, password or not", () => {
  for (const password of [PASSWORD, ""]) {
    assert.equal(status(gate(req("/mcp", { method: "POST" }), password)), 401, "no credentials");
    assert.equal(status(gate(req("/mcp"), password)), 401, "GET with no credentials");
    assert.equal(status(gate(req("/mcp", { method: "POST", headers: { Authorization: basic(PASSWORD) } }), password)), 401, "the site password does not open /mcp");
    assert.equal(status(gate(req("/mcp", { method: "POST", headers: { Authorization: "Bearer nope" } }), password)), 401, "not key-shaped");
    assert.equal(status(gate(req("/mcp", { method: "POST", headers: { Authorization: `Bearer ${KEY}x` } }), password)), 401, "too long");
    assert.equal(status(gate(req("/mcp?key=ol_short", { method: "POST" }), password)), 401);
  }
  const denied = gate(req("/mcp", { method: "POST" }), PASSWORD) as Response;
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
});

test("privacy and terms are open to anyone, password or not, but only for reading", () => {
  for (const p of ["/privacy", "/terms", "/terms/"]) assert.equal(status(gate(req(p), PASSWORD)), "legal");
  assert.equal(status(gate(req("/api/email/unsubscribe?u=1&k=tips&s=x"), PASSWORD)), "legal", "the signed unsubscribe link needs no session");
  assert.notEqual(status(gate(req("/api/email/unsubscribe/other"), PASSWORD)), "legal");
  assert.notEqual(status(gate(req("/privacy", { method: "POST" }), PASSWORD)), "legal");
  assert.notEqual(status(gate(req("/privacy-x"), PASSWORD)), "legal");
});
