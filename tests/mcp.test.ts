import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { agentTools, mcpHandler } from "../lib/server/mcp/server";
import type { AgentCtx } from "../lib/server/mcp/tool";

// Every tool, the portal domain ones included (they're offered where custom portal domains are set up).
const tools = agentTools(true);
const named = (name: string) => {
  const t = tools.find((x) => x.name === name);
  assert.ok(t, `${name} is offered`);
  return t.annotations;
};

test("every MCP tool says what it does to the world", () => {
  assert.ok(tools.length > 20);
  for (const t of tools) {
    const a = t.annotations;
    assert.equal(a.title, t.title, t.name);
    for (const hint of ["readOnlyHint", "destructiveHint", "idempotentHint", "openWorldHint"] as const) assert.equal(typeof a[hint], "boolean", `${t.name} ${hint}`);
  }
});

test("reads are read-only, and nothing that spends is called safe to repeat", () => {
  for (const t of tools.filter((x) => /^(list|get|estimate)_/.test(x.name))) assert.equal(t.annotations.readOnlyHint, true, t.name);
  const spenders = tools.filter((x) => x.name.startsWith("run_") || x.name === "find_business");
  assert.ok(spenders.length >= 6);
  for (const t of spenders) assert.deepEqual([t.annotations.readOnlyHint, t.annotations.idempotentHint, t.annotations.openWorldHint], [false, false, true], t.name);
  assert.equal(named("estimate_geogrid").openWorldHint, false, "an estimate is worked out here, with no call out");
  assert.equal(named("get_budget").openWorldHint, true, "it asks DataForSEO for the balance");
});

test("tools that remove or replace something are marked destructive, and adding is not", () => {
  for (const name of ["remove_portal_domain", "set_portal_domain", "update_scan_schedule", "schedule_scan", "update_client_portal", "update_client"]) {
    const a = named(name);
    assert.deepEqual([a.readOnlyHint, a.destructiveHint], [false, true], name);
  }
  assert.equal(named("update_client_portal").idempotentHint, false, "newLink makes a new link every time");
  assert.deepEqual([named("add_client").destructiveHint, named("add_client").idempotentHint], [false, true]);
  for (const t of tools.filter((x) => x.annotations.readOnlyHint)) assert.equal(t.annotations.destructiveHint, false, t.name);
});

/** One JSON-RPC call to the MCP endpoint, as a client makes it with a valid key. */
async function call<T>(method: string, params: object): Promise<T> {
  const ctx = { db: {}, org: "org", payer: { id: "org", plan: "pro", creds: {} }, creds: {}, origin: "https://app.example.test", demo: true } as unknown as AgentCtx;
  const res = await mcpHandler(ctx).fetch(
    new Request("https://app.example.test/mcp", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }),
    { authInfo: { token: "", clientId: "key", scopes: [] } },
  );
  assert.equal(res.status, 200);
  const text = await res.text();
  return (JSON.parse(/^data: (.*)$/m.exec(text)?.[1] ?? text) as { result: T }).result;
}

const SAAS = { CF_SAAS_TOKEN: "token", CF_SAAS_ZONE_ID: "zone", CF_SAAS_CNAME_TARGET: "portals.example.test", CF_SAAS_WORKER: "heatmapseo" };

/** Runs `fn` on a server with custom portal domains set up (placeholder Cloudflare for SaaS settings). */
async function withDomains<T>(fn: () => Promise<T>): Promise<T> {
  Object.assign(process.env, SAAS);
  try {
    return await fn();
  } finally {
    for (const k of Object.keys(SAAS)) delete process.env[k];
  }
}

const listTools = async () => (await call<{ tools: { name: string; description: string; annotations: unknown }[] }>("tools/list", {})).tools;
const readInstructions = async () => (await call<{ instructions: string }>("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } })).instructions;

test("an MCP client sees the annotations in tools/list", async () => {
  const listed = await withDomains(listTools);
  assert.deepEqual(Object.fromEntries(listed.map((t) => [t.name, t.annotations])), Object.fromEntries(tools.map((t) => [t.name, t.annotations])));
});

test("without custom portal domains set up, agents aren't offered the portal domain tools", async () => {
  const DOMAIN_TOOLS = ["get_portal_domain", "set_portal_domain", "remove_portal_domain"];
  const listed = (await listTools()).map((t) => t.name);
  for (const name of DOMAIN_TOOLS) assert.ok(!listed.includes(name), name);
  assert.ok(listed.includes("update_client_portal"), "the portal itself is still there");
  assert.doesNotMatch(await readInstructions(), /portal_domain|its own domain/);

  const withThem = await withDomains(async () => ({
    listed: (await listTools()).map((t) => t.name),
    instructions: await readInstructions(),
    domain: (await call<{ content: { text: string }[] }>("tools/call", { name: "get_portal_domain", arguments: {} })).content[0].text,
  }));
  for (const name of DOMAIN_TOOLS) assert.ok(withThem.listed.includes(name), name);
  assert.match(withThem.instructions, /can put every client's portal on its own domain \(one per workspace\): get_portal_domain, set_portal_domain, remove_portal_domain\./);
  assert.equal(withThem.domain, "No domain is set. Use set_portal_domain with a subdomain the agency owns, like reports.theiragency.com.", "a self-host has no add-on to mention");
});

test("a self-host's agents aren't told about the paid portal add-on; the hosted app's are", async () => {
  const read = () =>
    withDomains(async () => {
      const [instructions, listed] = [await readInstructions(), await listTools()];
      const text = (name: string) => listed.find((t) => t.name === name)!.description;
      return { instructions, set: text("set_portal_domain"), get: text("get_portal_domain") };
    });
  const self = await read();
  for (const [what, text] of Object.entries(self)) assert.doesNotMatch(text, /add-on|\$20/, what);
  assert.match(self.set, /^Free\. Sets the agency's own domain for client portals/);

  process.env.HEATMAPSEO_HOSTED = "true";
  const quiet = console.error;
  console.error = () => {};
  try {
    const hostedApp = await read();
    assert.match(hostedApp.set, /^Free \(needs the White-label portal add-on, \$20\/mo\)/);
    assert.match(hostedApp.get, /whether the White-label portal add-on is on/);
    assert.match(hostedApp.instructions, /With the White-label portal add-on, the agency can put/);
  } finally {
    console.error = quiet;
    delete process.env.HEATMAPSEO_HOSTED;
  }
});

test("server.json, the MCP Registry listing, matches the server and the repo", async () => {
  const listing = JSON.parse(readFileSync(new URL("../server.json", import.meta.url), "utf8"));
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  const { serverInfo } = await call<{ serverInfo: Record<string, unknown> }>("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
  for (const field of ["title", "version", "description", "websiteUrl", "icons"]) assert.deepEqual(serverInfo[field], listing[field], field);
  assert.equal(listing.version, pkg.version, "a release bumps package.json, the server and server.json together");

  assert.match(listing.name, /^com\.heatmapseo\/[a-z0-9._-]+$/);
  assert.ok(listing.description.length <= 100, "the registry caps descriptions at 100 characters");
  const [remote] = listing.remotes;
  assert.equal(remote.type, "streamable-http");
  assert.equal(new URL(remote.url).pathname, "/mcp");
  const [auth] = remote.headers;
  assert.deepEqual([auth.name, auth.value, auth.isSecret, auth.variables.api_key.isSecret], ["Authorization", "Bearer {api_key}", true, true]);
  for (const icon of listing.icons) {
    const path = /^https:\/\/raw\.githubusercontent\.com\/BennettBlackCode\/heatmapseo\/main\/(.+)$/.exec(icon.src)?.[1];
    assert.ok(path && existsSync(new URL(`../${path}`, import.meta.url)), `${icon.src} is a file in this repo`);
  }
});
