import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { formatSelfhostConfig, parseJsonc, selfhostConfig, workersDevUrl } from "../scripts/selfhost-config.mjs";

const hosted = parseJsonc(readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8"));
const database = { name: "heatmapseo", id: "11111111-2222-3333-4444-555555555555" };

test("wrangler.jsonc parses, comments and all", () => {
  assert.equal(hosted.name, "heatmapseo");
  assert.equal(hosted.d1_databases[0].binding, "DB");
  assert.deepEqual(parseJsonc('{ "url": "https://x.dev", // a comment\n /* more */ "list": [1, 2,], }'), { url: "https://x.dev", list: [1, 2] });
});

test("a self-host gets the hosted app's build settings and none of its accounts, domains or vars", () => {
  const c = selfhostConfig(hosted, { name: "my-seo", accountId: "acc", database });
  assert.equal(c.name, "my-seo");
  assert.equal(c.account_id, "acc");
  assert.equal(c.main, hosted.main);
  assert.equal(c.compatibility_date, hosted.compatibility_date);
  assert.deepEqual(c.compatibility_flags, hosted.compatibility_flags);
  assert.deepEqual(c.triggers, hosted.triggers);
  assert.deepEqual(c.d1_databases, [{ binding: "DB", database_name: "heatmapseo", database_id: database.id, migrations_dir: "migrations" }]);
  assert.deepEqual(c.services, [{ binding: "WORKER_SELF_REFERENCE", service: "my-seo" }]);
  assert.equal(c.workers_dev, true);
  assert.equal(c.routes, undefined, "no custom routes by default");
  assert.equal(c.send_email, undefined, "no email binding: links go to the log");
  assert.deepEqual(c.vars, {});

  const written = parseJsonc(formatSelfhostConfig(selfhostConfig(hosted, { name: "my-seo", accountId: "acc", database, url: "https://my-seo.acme.workers.dev" })));
  const values = JSON.stringify(written);
  for (const theirs of ["heatmapseo.com", "boldslate", "price_", hosted.d1_databases[0].database_id, hosted.vars.CF_SAAS_ZONE_ID, hosted.vars.CHATWOOT_WEBSITE_TOKEN]) assert.ok(!values.includes(theirs), theirs);
  assert.deepEqual(written.vars, { BETTER_AUTH_URL: "https://my-seo.acme.workers.dev" });
});

test("a self-host's own domain, sender and earlier settings are kept", () => {
  const c = selfhostConfig(hosted, { name: "heatmapseo", database, url: "https://seo.agency.com/", domain: "seo.agency.com", emailFrom: "SEO <seo@agency.com>" });
  assert.deepEqual(c.routes, [{ pattern: "seo.agency.com", custom_domain: true }]);
  assert.equal(c.vars.BETTER_AUTH_URL, "https://seo.agency.com");
  assert.equal(c.vars.EMAIL_FROM, "SEO <seo@agency.com>");
  assert.deepEqual(c.send_email, hosted.send_email);

  // A second run without the flags keeps what the first one wrote, plus vars added by hand.
  const again = selfhostConfig(hosted, { name: "heatmapseo", database, previous: { ...c, vars: { ...c.vars, EMAIL_BRAND: "Agency" } } });
  assert.deepEqual(again.routes, c.routes);
  assert.deepEqual(again.send_email, c.send_email);
  assert.deepEqual(again.vars, { BETTER_AUTH_URL: "https://seo.agency.com", EMAIL_FROM: "SEO <seo@agency.com>", EMAIL_BRAND: "Agency" });
});

test("the self-host config refuses bad input and anything in wrangler.jsonc it can't make its own", () => {
  assert.throws(() => selfhostConfig(hosted, { name: "My_SEO", database }), /Worker name/);
  assert.throws(() => selfhostConfig(hosted, { name: "seo", database, domain: "https://seo.agency.com" }), /hostname/);
  assert.throws(() => selfhostConfig(hosted, { name: "seo", database, emailFrom: "nobody" }), /sender/);
  assert.throws(() => selfhostConfig({ ...hosted, kv_namespaces: [{ binding: "KV", id: "theirs" }] }, { name: "seo", database }), /kv_namespaces/);
  assert.throws(() => selfhostConfig({ ...hosted, services: [{ binding: "OTHER", service: "x" }] }, { name: "seo", database }), /OTHER/);
});

test("the workers.dev address is read from wrangler's output", () => {
  const out = "Uploaded my-seo (3.2 sec)\nDeployed my-seo triggers (0.8 sec)\n  \x1b[36mhttps://my-seo.acme-co.workers.dev\x1b[39m\n  schedule: */2 * * * *";
  assert.equal(workersDevUrl(out, "my-seo"), "https://my-seo.acme-co.workers.dev");
  assert.equal(workersDevUrl("https://other.acme.workers.dev", "my-seo"), null);
  assert.equal(workersDevUrl("no address here", "my-seo"), null);
});
