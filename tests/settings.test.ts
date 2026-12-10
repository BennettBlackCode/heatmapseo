import assert from "node:assert/strict";
import { test } from "node:test";
import { createApiKey, KEY_SHAPE, keyFromRequest, listApiKeys, revokeApiKey, verifyApiKey } from "../lib/server/api-keys";
import { seal, unseal, usableSecret } from "../lib/server/secrets";
import { deleteSettings, loadStored, maskKey, maskLogin, putSetting, sealStatement } from "../lib/server/settings";
import { resolveCreds } from "../lib/server/tenant";
import { memoryDb } from "./d1.mjs";

const SECRET = "k3yk3yk3yk3yk3yk3yk3yk3yk3yk3yk3yk3yk3yk3y=";
const OTHER = "0therSecret0therSecret0therSecret0therSecret";
const ORG = "org-a";

test("a sealed value opens only with the same secret and the same setting name", async () => {
  const sealed = await seal(SECRET, "dataforseo_password", "hunter2");
  assert.match(sealed, /^v1\.[\w-]+\.[\w-]+$/);
  assert.ok(!sealed.includes("hunter2"));
  assert.equal(await unseal(SECRET, "dataforseo_password", sealed), "hunter2");
  assert.equal(await unseal(OTHER, "dataforseo_password", sealed), null, "another secret");
  assert.equal(await unseal(SECRET, "google_places_key", sealed), null, "moved to another row");
  assert.equal(await unseal(SECRET, "dataforseo_password", sealed.slice(0, -2) + (sealed.endsWith("A") ? "B" : "A") + "A"), null, "tampered");
  assert.notEqual(await seal(SECRET, "dataforseo_password", "hunter2"), sealed, "a fresh IV every time");
});

test("short secrets are refused", async () => {
  assert.equal(usableSecret(undefined), false);
  assert.equal(usableSecret("short"), false);
  assert.equal(usableSecret(SECRET), true);
  await assert.rejects(sealStatement(memoryDb(), ORG, "short", "google_places_key", "x"));
});

test("saved keys are stored encrypted and read back with the secret", async () => {
  const db = memoryDb();
  await db.batch([await sealStatement(db, ORG, SECRET, "dataforseo_login", "me@example.com"), await sealStatement(db, ORG, SECRET, "dataforseo_password", "hunter2")]);
  await putSetting(db, ORG, "spend_cap_usd", "25").run();

  const rows = (await db.prepare("SELECT key, value, secret FROM settings").all<{ key: string; value: string; secret: number }>()).results;
  for (const row of rows.filter((r) => r.secret)) assert.ok(!/hunter2|example\.com/.test(row.value), `${row.key} is not plain text`);

  const stored = await loadStored(db, ORG, SECRET);
  assert.deepEqual(stored.values, { DATAFORSEO_LOGIN: "me@example.com", DATAFORSEO_PASSWORD: "hunter2" });
  assert.equal(stored.capUsd, 25);
  assert.deepEqual(stored.unreadable, []);

  // Without the secret, or with another one, the keys are unusable, and say so.
  for (const secret of [undefined, OTHER]) {
    const locked = await loadStored(db, ORG, secret);
    assert.deepEqual(locked.values, {});
    assert.deepEqual(locked.unreadable.sort(), ["dataforseo_login", "dataforseo_password"]);
    assert.equal(locked.capUsd, 25, "plain settings still read");
  }

  assert.deepEqual((await loadStored(db, "org-b", SECRET)).values, {}, "another workspace has none of them");
  assert.equal((await loadStored(db, "org-b", SECRET)).capUsd, null);

  await deleteSettings(db, ORG, ["dataforseo_login", "dataforseo_password"]).run();
  assert.deepEqual((await loadStored(db, ORG, SECRET)).values, {});
});

test("keys sealed before accounts still open in the legacy workspace", async () => {
  const db = memoryDb();
  // Migration 0011 moved every old settings row to org 'legacy' unchanged; the row name is what the seal is bound to.
  await db.prepare("INSERT INTO settings (org_id, key, value, secret, updated_at) VALUES ('legacy', 'dataforseo_password', ?1, 1, '2026-01-01')").bind(await seal(SECRET, "dataforseo_password", "old-pw")).run();
  assert.equal((await loadStored(db, "legacy", SECRET)).values.DATAFORSEO_PASSWORD, "old-pw");
});

test("the demo switch is per workspace", async () => {
  const db = memoryDb();
  await putSetting(db, ORG, "demo", "1").run();
  assert.equal((await loadStored(db, ORG, SECRET)).demo, true);
  assert.equal((await loadStored(db, "org-b", SECRET)).demo, false);
});

test("Pro runs on its own key once saved and the platform's until then; Free always on the platform's", () => {
  const env = { DATAFORSEO_LOGIN: "platform@x.com", DATAFORSEO_PASSWORD: "platform-pw", GOOGLE_PLACES_API_KEY: "platform-places" };
  const saved = { values: { DATAFORSEO_LOGIN: "own@x.com", DATAFORSEO_PASSWORD: "own-pw" }, demo: false };
  assert.deepEqual(resolveCreds(env, saved, "pro"), { source: "own", dataforseo: { login: "own@x.com", password: "own-pw" }, places: "platform-places" });
  assert.equal(resolveCreds(env, saved, "lifetime").source, "own");
  assert.deepEqual(resolveCreds(env, saved, "free").dataforseo, { login: "platform@x.com", password: "platform-pw" }, "free uses the platform key, never its own");
  assert.equal(resolveCreds(env, saved, "free").source, "platform", "free too");
  assert.equal(resolveCreds(env, { values: {}, demo: false }, "pro").source, "platform", "pro without a saved key runs on its included scans");
  assert.equal(resolveCreds({}, { values: {}, demo: false }, "free").source, "demo", "no platform key: demo");
  assert.equal(resolveCreds(env, { ...saved, demo: true }, "pro").source, "demo", "the demo switch");
  assert.equal(resolveCreds({ ...env, HEATMAPSEO_PROVIDER: "mock" }, saved, "pro").source, "demo", "forced demo");
  assert.equal(resolveCreds(env, { values: { ...saved.values, GOOGLE_PLACES_API_KEY: "own-places" }, demo: false }, "pro").places, "own-places");
  assert.equal(resolveCreds(env, { values: { DATAFORSEO_LOGIN: "own@x.com" }, demo: false }, "pro").source, "platform", "half a pair is no key");
});

test("masks never contain the secret", () => {
  assert.equal(maskLogin("bennett@example.com"), "ben•••@example.com");
  assert.equal(maskLogin("ab@example.com"), "a•••@example.com");
  assert.equal(maskKey("AIzaSyD-abcdefghijklmnopqrstuvwxyz1234"), "AIza••••••••1234");
  assert.equal(maskKey("short"), "••••••••");
});

test("API keys: shown once, stored hashed, checked by hash, gone when revoked", async () => {
  const db = memoryDb();
  const { key, info } = await createApiKey(db, ORG, "Claude Code");
  assert.ok(key.startsWith("hs_"));
  assert.match(key, KEY_SHAPE);
  assert.equal(info.name, "Claude Code");

  const row = (await db.prepare("SELECT * FROM api_keys").first<Record<string, string>>())!;
  assert.match(row.hash, /^[a-f0-9]{64}$/);
  assert.ok(!Object.values(row).some((v) => typeof v === "string" && v.includes(key.slice(12))), "the key itself is not in the database");
  assert.ok(key.startsWith(row.prefix) && row.prefix.length < 12);

  const owner = await verifyApiKey(db, key);
  assert.equal(owner?.id, info.id);
  assert.equal(owner?.orgId, ORG, "the key acts as its workspace");
  assert.ok((await listApiKeys(db, ORG))[0].lastUsedAt, "last use is stamped");
  assert.deepEqual(await listApiKeys(db, "org-b"), [], "another workspace doesn't see it");
  assert.equal(await revokeApiKey(db, "org-b", info.id), false, "or revoke it");
  assert.equal(await verifyApiKey(db, key.slice(0, -1) + (key.endsWith("A") ? "B" : "A")), null, "one character off");
  assert.equal(await verifyApiKey(db, "ol_nope"), null);
  assert.equal(await verifyApiKey(db, null), null);

  assert.equal(await revokeApiKey(db, ORG, info.id), true);
  assert.equal(await verifyApiKey(db, key), null, "revoked keys stop working at once");
  assert.equal(await revokeApiKey(db, ORG, info.id), false);
});

test("a key is read from the bearer header or ?key=, and only when key-shaped", () => {
  const key = `ol_${"b".repeat(43)}`;
  const at = (url: string, headers: Record<string, string> = {}) => keyFromRequest(new Request(url, { headers }));
  assert.equal(at("https://x.test/mcp", { Authorization: `Bearer ${key}` }), key);
  assert.equal(at("https://x.test/mcp", { Authorization: `bearer ${key}` }), key);
  assert.equal(at(`https://x.test/mcp?key=${key}`), key);
  assert.equal(at("https://x.test/mcp", { Authorization: `Basic ${btoa(`u:${key}`)}` }), null);
  assert.equal(at("https://x.test/mcp", { Authorization: "Bearer something-else" }), null);
  assert.equal(at("https://x.test/mcp"), null);
});

test("keys made before the rename (ol_) still work", async () => {
  const db = memoryDb();
  const old = `ol_${"c".repeat(43)}`;
  const { sha256Hex } = await import("../lib/server/secrets");
  await db.prepare("INSERT INTO api_keys (id, name, prefix, hash, created_at, org_id) VALUES ('abcdef012345', 'Old', 'ol_cccccc', ?1, '2026-01-01', 'legacy')").bind(await sha256Hex(old)).run();
  assert.equal((await verifyApiKey(db, old))?.orgId, "legacy");
  assert.equal(keyFromRequest(new Request("https://x.test/mcp", { headers: { Authorization: `Bearer ${old}` } })), old);
});
