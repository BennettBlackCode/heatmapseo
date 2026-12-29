import assert from "node:assert/strict";
import { test } from "node:test";
import { betterAuth } from "better-auth";
import { accountEvent, allowed, publicEvent, type Visit } from "../lib/server/acquisition";
import { authOptions } from "../lib/server/auth";
import { gate } from "../lib/server/gate";
import { memoryDb } from "./d1.mjs";

const app = "https://app.heatmapseo.com";
const site = "https://heatmapseo.com";
const beacon = (origin: string, extra: Record<string, string> = {}) =>
  new Request(app + "/api/acquisition", { method: "POST", headers: { origin, "user-agent": "Mozilla/5.0 Claude-Agent/1.0", ...extra } });
const landing = () => publicEvent(beacon(site), "event=$pageview&path=/blog/example/&ref=google.com&utm_campaign=winter&utm_source=search&utm_content=x&email=secret&gclid=secret")!;

test("a safe public landing, CTA, app page and account share a visit without exposing raw browser or form data", () => {
  const { cookie, record } = landing();
  assert.match(cookie, /Path=\/; Max-Age=1800; HttpOnly; Secure; SameSite=Lax/);
  assert.equal(record.properties.$current_url, site + "/blog/example/");
  assert.equal(record.properties.$referring_domain, "google.com");
  assert.equal(record.properties.agent_browser, "Claude-Agent");
  assert.equal(record.properties.utm_campaign, "winter");
  assert.doesNotMatch(JSON.stringify(record), /secret|gclid|Mozilla|utm_content/);
  const headers = { cookie: "theme=light; " + cookie.split(";")[0] };
  const click = publicEvent(beacon(site, headers), "event=sign_up_click&path=/")!;
  const form = publicEvent(beacon(app, headers), "event=$pageview&path=/sign-up&ref=heatmapseo.com&utm_source=bad%40email.com")!;
  assert.equal(form.record.properties.$referring_domain, undefined);
  assert.equal(form.record.properties.utm_source, undefined);
  const signup = accountEvent(beacon(app, headers), "opaque-id", "google");
  assert.equal(signup.properties.method, "google");
  assert.equal(signup.properties.account_id, "opaque-id");
  for (const e of [click.record, form.record, signup]) assert.equal(e.properties.$session_id, record.distinctId);
  assert.notEqual(landing().record.distinctId, record.distinctId);
});

test("honor regional exclusions and browser preferences, reject unauthorized pages, origins and made-up conversions", () => {
  assert.ok(allowed(beacon(site), "US"));
  for (const country of ["GB", "IS", "DE", "CH", "XX", undefined]) assert.equal(allowed(beacon(site), country), false);
  for (const key of ["DNT", "Sec-GPC"]) assert.equal(allowed(beacon(site, { [key]: "1" }), "US"), false);
  assert.equal(allowed(new Request("https://local.test/sign-up"), "US"), false);
  assert.equal(allowed(beacon(site, { "user-agent": "Googlebot/2.1" }), "US"), false);
  assert.equal(publicEvent(beacon(site), "event=sign_up&path=/"), undefined);
  assert.equal(publicEvent(beacon("https://example.org"), "event=$pageview&path=/"), undefined);
  for (const path of ["/share/secret", "/clients", "/accept-invite/123", "/sign-up?email=info"]) {
    assert.equal(publicEvent(beacon(app), "event=$pageview&path=" + path), undefined);
  }
  assert.equal(gate(beacon(site), ""), "auth");
  assert.ok(gate(new Request(app + "/api/acquisition"), "") instanceof Response);
  assert.ok(gate(beacon(site), "protected") instanceof Response);
});

test("Better Auth records real account creation once, skips invitations, and works if capture fails", async () => {
  const db = memoryDb();
  const events: Visit[] = [];
  const quiet = console.log;
  console.log = () => {};
  try {
    const options = authOptions(db, {
      BETTER_AUTH_URL: app, BETTER_AUTH_SECRET: "test-key-for-acquisition-with-at-least-32-characters",
      onSignup(request, userId, method) {
        events.push(accountEvent(request, userId, method));
        throw new Error("Simulate unavailable analytics");
      },
    });
    const auth = betterAuth({ ...options, database: db.raw, rateLimit: { enabled: false } });
    const { cookie, record } = landing();
    const signup = (email: string, callbackURL: string) => auth.handler(new Request(app + "/api/auth/sign-up/email", {
      method: "POST", headers: { "Content-Type": "application/json", origin: app, cookie: cookie.split(";")[0] },
      body: JSON.stringify({ name: "Sample", email, password: "fixture-password", callbackURL }),
    }));
    assert.equal((await signup("example@example.org", "/")).status, 200);
    await signup("example@example.org", "/");
    assert.equal((await signup("invited@example.org", "/accept-invite/123")).status, 200);
    assert.equal(events.length, 1);
    assert.equal(events[0].properties.method, "email");
    assert.equal(events[0].distinctId, record.distinctId);
    assert.doesNotMatch(JSON.stringify(events), /@|Sample|fixture-password/);
  } finally {
    console.log = quiet;
    db.raw.close();
  }
});

test("Google signup carries the original session across the redirect, a later login does not count again", async () => {
  const db = memoryDb();
  const events: Visit[] = [];
  const options = authOptions(db, {
    BETTER_AUTH_URL: app, BETTER_AUTH_SECRET: "test-key-for-acquisition-with-at-least-32-characters",
    GOOGLE_CLIENT_ID: "fixture", GOOGLE_CLIENT_SECRET: "fixture",
    onSignup: (request, userId, method) => events.push(accountEvent(request, userId, method)),
  });
  const auth = betterAuth({
    ...options, database: db.raw, rateLimit: { enabled: false },
    socialProviders: { google: {
      ...options.socialProviders.google!,
      getUserInfo: async () => ({
        user: { name: "Sample", email: "google@example.org", emailVerified: true },
        data: {
          sub: "test-google", name: "Sample", email: "google@example.org", email_verified: true,
          given_name: "Sample", family_name: "Test", picture: "", aud: "fixture", azp: "fixture", iss: "https://accounts.google.com", iat: 1, exp: 2,
        },
      }),
    } },
  });
  const { cookie, record } = landing();
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () => Response.json({ access_token: "unit-test-only", token_type: "Bearer", expires_in: 3600 });
    for (const expected of ["/sign-up/done", "/"]) {
      const start = await auth.handler(new Request(app + "/api/auth/sign-in/social", {
        method: "POST", headers: { "Content-Type": "application/json", origin: app },
        body: JSON.stringify({ provider: "google", callbackURL: "/", newUserCallbackURL: "/sign-up/done?next=%2F", disableRedirect: true }),
      }));
      assert.equal(start.status, 200);
      const state = new URL(((await start.json()) as { url: string }).url).searchParams.get("state")!;
      const cookies = [...start.headers.getSetCookie(), cookie].map((c) => c.split(";")[0]).join("; ");
      const result = await auth.handler(new Request(app + "/api/auth/callback/google?" + new URLSearchParams({ code: "test", state }), { headers: { cookie: cookies } }));
      assert.equal(new URL(result.headers.get("location")!, app).pathname, expected);
    }
    assert.equal(events.length, 1);
    assert.equal(events[0].properties.method, "google");
    assert.equal(events[0].distinctId, record.distinctId);
  } finally {
    globalThis.fetch = original;
    db.raw.close();
  }
});
