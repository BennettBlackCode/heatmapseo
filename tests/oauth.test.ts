import "./hosted.ts";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { test } from "node:test";
import { betterAuth } from "better-auth";
import { authOptions } from "../lib/server/auth";
import { gate } from "../lib/server/gate";
import { accessTokenFromRequest, clientView, disconnectApp, listConnectedApps, mcpResource, protectedResource, purgeOAuth, resumeAuthorize, verifyAccessToken } from "../lib/server/oauth";
import { ensureWorkspace } from "../lib/server/tenant";
import { memoryDb } from "./d1.mjs";

const ORIGIN = "https://app.heatmapseo.com";
const RESOURCE = mcpResource(ORIGIN);
const CALLBACK = "https://claude.ai/api/mcp/auth_callback";
const ENV = { BETTER_AUTH_URL: ORIGIN, BETTER_AUTH_SECRET: "kJ8s0aPq3nVx7Lw2RtYz5BcD9fGh1MjN4uEi6QoK" };
const DAY = 24 * 3600_000;

type Db = ReturnType<typeof memoryDb>;

/** A server with one signed-in owner, and the calls a client and their browser make. */
async function setup() {
  const db = memoryDb();
  const auth = betterAuth({ ...authOptions(db, ENV), database: db.raw, rateLimit: { enabled: false } });
  const post = (path: string, body: object | URLSearchParams, headers: Record<string, string> = {}) =>
    auth.handler(new Request(`${ORIGIN}/api/auth${path}`, { method: "POST", headers: { ...(body instanceof URLSearchParams ? { "Content-Type": "application/x-www-form-urlencoded" } : { "Content-Type": "application/json" }), ...headers }, body: body instanceof URLSearchParams ? body : JSON.stringify(body) }));

  const signIn = async (email: string) => {
    await post("/sign-up/email", { name: email.split("@")[0], email, password: "correct horse battery" });
    await db.prepare(`UPDATE "user" SET "emailVerified" = 1 WHERE email = ?1`).bind(email).run();
    const res = await post("/sign-in/email", { email, password: "correct horse battery" });
    assert.equal(res.status, 200);
    const user = (await db.prepare(`SELECT id, name, email FROM "user" WHERE email = ?1`).bind(email).first()) as { id: string; name: string; email: string };
    return { user, headers: { Cookie: res.headers.getSetCookie().map((c: string) => c.split(";")[0]).join("; "), Origin: ORIGIN } };
  };
  const register = async (body: object = {}) => {
    const res = await post("/oauth2/register", { client_name: "Claude", redirect_uris: [CALLBACK], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none", ...body });
    return { status: res.status, client: (await res.json()) as { client_id: string; client_secret?: string } };
  };
  const authorize = (query: Record<string, string>, headers: Record<string, string> = {}) => auth.handler(new Request(`${ORIGIN}/api/auth/oauth2/authorize?${new URLSearchParams(query)}`, { headers }));
  const token = (body: Record<string, string>) => post("/oauth2/token", new URLSearchParams(body));
  return { db, auth, post, signIn, register, authorize, token };
}

const pkce = () => {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
};
const ask = (client_id: string, challenge: string, more: Record<string, string> = {}) => ({ response_type: "code", client_id, redirect_uri: CALLBACK, scope: "mcp offline_access", state: "st", code_challenge: challenge, code_challenge_method: "S256", resource: RESOURCE, ...more });
const location = (res: Response) => new URL(res.headers.get("Location") ?? "", ORIGIN);

/** The whole way through: registered, agreed to, and swapped for tokens. */
async function connect(s: Awaited<ReturnType<typeof setup>>, who: Awaited<ReturnType<typeof s.signIn>>) {
  const { client } = await s.register();
  const { verifier, challenge } = pkce();
  const consent = location(await s.authorize(ask(client.client_id, challenge), who.headers));
  assert.equal(consent.pathname, "/connect");
  const agreed = await s.post("/oauth2/consent", { accept: true, oauth_query: consent.search.slice(1) }, who.headers);
  assert.equal(agreed.status, 200, await agreed.clone().text());
  const back = new URL(((await agreed.json()) as { url: string }).url);
  assert.equal(back.origin + back.pathname, CALLBACK);
  assert.equal(back.searchParams.get("state"), "st");
  const swap = { grant_type: "authorization_code", code: back.searchParams.get("code")!, redirect_uri: CALLBACK, client_id: client.client_id, resource: RESOURCE };
  const res = await s.token({ ...swap, code_verifier: verifier });
  const tokens = (await res.json()) as { access_token: string; refresh_token: string; expires_in: number };
  assert.equal(res.status, 200, JSON.stringify(tokens));
  return { client, swap, verifier, tokens };
}

const verify = (db: Db, token: string, now?: string) => verifyAccessToken(db, token, RESOURCE, now);

test("the metadata says where to sign in, register and swap codes", async () => {
  const { auth } = await setup();
  assert.deepEqual(protectedResource(ORIGIN).authorization_servers, [`${ORIGIN}/api/auth`]);
  assert.equal(protectedResource(ORIGIN).resource, `${ORIGIN}/mcp`);
  const res = await auth.handler(new Request(`${ORIGIN}/api/auth/.well-known/oauth-authorization-server`));
  const meta = (await res.json()) as Record<string, unknown>;
  assert.equal(meta.issuer, `${ORIGIN}/api/auth`);
  assert.equal(meta.authorization_endpoint, `${ORIGIN}/api/auth/oauth2/authorize`);
  assert.equal(meta.token_endpoint, `${ORIGIN}/api/auth/oauth2/token`);
  assert.equal(meta.registration_endpoint, `${ORIGIN}/api/auth/oauth2/register`);
  assert.deepEqual(meta.code_challenge_methods_supported, ["S256"]);
  assert.deepEqual(meta.scopes_supported, ["mcp", "offline_access"]);
  assert.ok((meta.token_endpoint_auth_methods_supported as string[]).includes("none"));
});

test("sign in, agree, and the token opens that person's workspace; nothing is stored readable", async () => {
  const s = await setup();
  const who = await s.signIn("owner@agency.com");
  const org = await ensureWorkspace(s.db, who.user);
  const { client, tokens } = await connect(s, who);
  assert.match(tokens.access_token, /^hso_[A-Za-z]{32}$/);
  assert.match(tokens.refresh_token, /^hsr_/);
  assert.deepEqual(await verify(s.db, tokens.access_token), { userId: who.user.id, orgId: org, clientId: client.client_id });
  for (const table of ["oauthAccessToken", "oauthRefreshToken"]) {
    const rows = JSON.stringify((await s.db.prepare(`SELECT * FROM "${table}"`).all()).results);
    assert.ok(!rows.includes(tokens.access_token.slice(4)) && !rows.includes(tokens.refresh_token.slice(4)), table);
  }
  assert.equal(await verify(s.db, `hso_${"A".repeat(32)}`), null);
  assert.equal(await verify(s.db, tokens.refresh_token), null, "a refresh token is not an access token");
  assert.equal(await verifyAccessToken(s.db, tokens.access_token, "https://elsewhere.test/mcp"), null, "issued for this server only");
  assert.equal(await verify(s.db, tokens.access_token, new Date(Date.now() + 2 * 3600_000).toISOString()), null, "expired");
  assert.deepEqual(await clientView(s.db, client.client_id, CALLBACK), { name: "Claude", host: "claude.ai" });
});

test("signing out of the browser ends the token in hand, and the app stays connected by refreshing", async () => {
  const s = await setup();
  const who = await s.signIn("owner@agency.com");
  const { client, tokens } = await connect(s, who);
  assert.equal((await s.post("/sign-out", {}, who.headers)).status, 200);
  assert.equal(await verify(s.db, tokens.access_token), null);
  const res = await s.token({ grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: client.client_id });
  assert.equal(res.status, 200);
  assert.ok(await verify(s.db, ((await res.json()) as typeof tokens).access_token));
});

test("a refresh gives new tokens for the same workspace", async () => {
  const s = await setup();
  const who = await s.signIn("owner@agency.com");
  const { client, tokens } = await connect(s, who);
  const res = await s.token({ grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: client.client_id, resource: RESOURCE });
  const next = (await res.json()) as typeof tokens;
  assert.equal(res.status, 200, JSON.stringify(next));
  assert.notEqual(next.access_token, tokens.access_token);
  const org = await ensureWorkspace(s.db, who.user);
  assert.equal((await verify(s.db, next.access_token))?.orgId, org);
  assert.equal((await listConnectedApps(s.db, org)).length, 1);
});

test("a code works once, only with its verifier, and only with PKCE", async () => {
  const s = await setup();
  const who = await s.signIn("owner@agency.com");
  const { client, swap, verifier } = await connect(s, who);
  assert.notEqual((await s.token({ ...swap, code_verifier: verifier })).status, 200, "used already");

  const { challenge } = pkce();
  const again = location(await s.authorize(ask(client.client_id, challenge), who.headers));
  assert.equal(again.origin + again.pathname, CALLBACK, "agreed already: straight back");
  assert.notEqual((await s.token({ ...swap, code: again.searchParams.get("code")!, code_verifier: pkce().verifier })).status, 200, "someone else's verifier");

  const bare = location(await s.authorize({ response_type: "code", client_id: client.client_id, redirect_uri: CALLBACK, scope: "mcp", state: "st" }, who.headers));
  assert.equal(bare.searchParams.get("error"), "invalid_request");
});

test("a code never goes to an address the app didn't register", async () => {
  const s = await setup();
  const who = await s.signIn("owner@agency.com");
  const { client } = await s.register();
  const res = location(await s.authorize({ ...ask(client.client_id, pkce().challenge), redirect_uri: "https://evil.test/cb" }, who.headers));
  assert.notEqual(res.host, "evil.test");
  assert.equal(res.searchParams.get("code"), null);
  assert.equal((await s.register({ redirect_uris: ["http://evil.test/cb"] })).status, 400, "nor may it register plain http");
});

test("an app on this computer may use any port", async () => {
  const s = await setup();
  const who = await s.signIn("owner@agency.com");
  const { status, client } = await s.register({ client_name: "Claude Code", redirect_uris: ["http://localhost:3118/callback"] });
  assert.equal(status, 201);
  const res = location(await s.authorize({ ...ask(client.client_id, pkce().challenge), redirect_uri: "http://localhost:3118/callback" }, who.headers));
  assert.equal(res.pathname, "/connect");
  assert.equal((await clientView(s.db, client.client_id, "http://localhost:3118/callback"))?.host, "this computer");
});

test("agreeing needs the provider's own signed request, and saying no gives nothing", async () => {
  const s = await setup();
  const who = await s.signIn("owner@agency.com");
  const { client } = await s.register();
  const consent = location(await s.authorize(ask(client.client_id, pkce().challenge), who.headers));
  const forged = new URLSearchParams(consent.search);
  forged.set("redirect_uri", "https://evil.test/cb");
  assert.equal((await s.post("/oauth2/consent", { accept: true, oauth_query: forged.toString() }, who.headers)).status, 400);
  assert.equal((await s.post("/oauth2/consent", { accept: true, oauth_query: consent.search.slice(1) })).status, 401, "no session");
  const no = (await (await s.post("/oauth2/consent", { accept: false, oauth_query: consent.search.slice(1) }, who.headers)).json()) as { url: string };
  assert.equal(new URL(no.url).searchParams.get("error"), "access_denied");
  assert.equal((await s.db.prepare(`SELECT count(*) AS n FROM "oauthConsent"`).first<{ n: number }>())?.n, 0);
});

test("someone signed out goes to sign in, and the request is picked up where it was", async () => {
  const s = await setup();
  const { client } = await s.register();
  const { challenge } = pkce();
  const signIn = location(await s.authorize({ ...ask(client.client_id, challenge), prompt: "login" }));
  assert.equal(signIn.pathname, "/sign-in");
  const next = resumeAuthorize(Object.fromEntries(signIn.searchParams));
  assert.ok(next && next.startsWith("/api/auth/oauth2/authorize?"));
  assert.deepEqual(Object.fromEntries(new URL(next, ORIGIN).searchParams), ask(client.client_id, challenge));
  const who = await s.signIn("owner@agency.com");
  assert.equal(location(await s.auth.handler(new Request(ORIGIN + next, { headers: who.headers }))).pathname, "/connect");
  assert.equal(resumeAuthorize({ next: "/tools" }), null);
  assert.equal(resumeAuthorize({}), null);
});

test("a member can't connect an app, and one who becomes a member loses the connection", async () => {
  const s = await setup();
  const who = await s.signIn("owner@agency.com");
  const org = await ensureWorkspace(s.db, who.user);
  const { tokens } = await connect(s, who);
  const role = (r: string) => s.db.prepare(`UPDATE member SET role = ?1 WHERE "userId" = ?2 AND "organizationId" = ?3`).bind(r, who.user.id, org).run();
  await role("admin");
  assert.ok(await verify(s.db, tokens.access_token));
  await role("member");
  assert.equal(await verify(s.db, tokens.access_token), null);

  const { client } = await s.register();
  const page = location(await s.authorize(ask(client.client_id, pkce().challenge), who.headers));
  assert.equal(page.pathname, "/connect", "told why there");
  assert.equal((await s.post("/oauth2/consent", { accept: true, oauth_query: page.search.slice(1) }, who.headers)).status, 403);
  await s.db.prepare(`DELETE FROM member WHERE "userId" = ?1`).bind(who.user.id).run();
  assert.equal(await verify(s.db, tokens.access_token), null, "removed from the workspace");
});

test("disconnecting ends the app's tokens at once, and only the workspace's own", async () => {
  const s = await setup();
  const who = await s.signIn("owner@agency.com");
  const org = await ensureWorkspace(s.db, who.user);
  const { client, tokens } = await connect(s, who);
  const [app] = await listConnectedApps(s.db, org);
  assert.deepEqual([app.name, app.by], ["Claude", "owner@agency.com"]);
  assert.deepEqual(await listConnectedApps(s.db, "someone-else"), []);
  assert.equal(await disconnectApp(s.db, "someone-else", app.id), false);
  assert.ok(await verify(s.db, tokens.access_token));
  assert.equal(await disconnectApp(s.db, org, app.id), true);
  assert.equal(await verify(s.db, tokens.access_token), null);
  const res = await s.token({ grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: client.client_id });
  assert.equal(res.status, 400);
  assert.equal(((await res.json()) as { error: string }).error, "invalid_grant", "what tells Claude to ask again");
  assert.deepEqual(await listConnectedApps(s.db, org), []);
});

test("a password reset ends the connections that person made", async () => {
  const s = await setup();
  const who = await s.signIn("owner@agency.com");
  const { client, tokens } = await connect(s, who);
  await s.post("/request-password-reset", { email: who.user.email, redirectTo: "/reset-password" });
  const row = await s.db.prepare(`SELECT identifier FROM verification WHERE identifier LIKE 'reset-password:%'`).first<{ identifier: string }>();
  assert.equal((await s.post("/reset-password", { token: row!.identifier.split(":")[1], newPassword: "another horse battery" })).status, 200);
  assert.equal(await verify(s.db, tokens.access_token), null);
  assert.equal((await s.token({ grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: client.client_id })).status, 400);
});

test("the hourly clear-out keeps live connections and drops what is over", async () => {
  const s = await setup();
  const who = await s.signIn("owner@agency.com");
  const { tokens } = await connect(s, who);
  await s.register({ client_name: "Never connected" });
  const count = async () => (await s.db.prepare(`SELECT (SELECT count(*) FROM "oauthClient") AS clients, (SELECT count(*) FROM "oauthAccessToken") AS tokens`).first<{ clients: number; tokens: number }>())!;
  await purgeOAuth(s.db);
  assert.deepEqual({ ...(await count()) }, { clients: 2, tokens: 1 });
  assert.ok(await verify(s.db, tokens.access_token));
  await purgeOAuth(s.db, Date.now() + 10 * DAY);
  assert.deepEqual({ ...(await count()) }, { clients: 2, tokens: 0 }, "the refresh token is good for 30 days");
  await purgeOAuth(s.db, Date.now() + 100 * DAY);
  assert.deepEqual({ ...(await count()) }, { clients: 0, tokens: 0 });
});

test("the provider's client management isn't served", async () => {
  const s = await setup();
  const who = await s.signIn("owner@agency.com");
  for (const path of ["/oauth2/create-client", "/oauth2/update-client", "/oauth2/introspect", "/admin/oauth2/create-client"]) assert.equal((await s.post(path, {}, who.headers)).status, 404, path);
});

test("the gate: a token opens /mcp only, discovery and the token endpoints are open, and a 401 says where to sign in", () => {
  const bearer = { Authorization: `Bearer hso_${"a".repeat(32)}` };
  const at = (path: string, init: RequestInit = {}, password = "") => gate(new Request(ORIGIN + path, init), password);
  assert.equal(at("/mcp", { method: "POST", headers: bearer }, "pw"), "mcp");
  for (const path of ["/api/clients", "/api/settings"]) assert.equal((at(path, { headers: bearer }) as Response).status, 401, path);
  assert.equal(accessTokenFromRequest(new Request(`${ORIGIN}/mcp?key=hso_${"a".repeat(32)}`)), null, "never in the URL");
  for (const path of ["/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/mcp", "/.well-known/oauth-authorization-server/api/auth", "/api/auth/oauth2/token", "/api/auth/oauth2/register"]) assert.equal(at(path, {}, "pw"), "auth", path);
  for (const path of ["/api/auth/oauth2/consent", "/api/auth/oauth2/authorize", "/connect"]) assert.equal((at(path, {}, "pw") as Response).status, 401, path);
  assert.equal((at("/connect?sig=1") as Response).headers.get("Location"), `/sign-in?next=${encodeURIComponent("/connect?sig=1")}`);

  const refused = at("/mcp", { method: "GET" }) as Response;
  assert.equal(refused.status, 401);
  assert.match(refused.headers.get("WWW-Authenticate")!, /resource_metadata="https:\/\/app\.heatmapseo\.com\/\.well-known\/oauth-protected-resource\/mcp"/);
});
