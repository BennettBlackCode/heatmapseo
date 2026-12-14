import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { GET, POST } from "../app/mcp/route";
import { scanUpsert } from "../lib/server/d1";
import { agentTools, KEY_NEEDED, keylessRequest, mcpHandler } from "../lib/server/mcp/server";
import type { AgentCtx } from "../lib/server/mcp/tool";
import { activePoints } from "../tools/geogrid/grid";
import { mockRank, SAMPLE_BUSINESSES } from "../tools/geogrid/providers/mock";
import { finishScan, mergeResults, newScan } from "../tools/geogrid/scan";
import { memoryDb } from "./d1.mjs";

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
async function call<T>(method: string, params: object, db: object = {}): Promise<T> {
  const ctx = { db, org: "org", payer: { id: "org", plan: "pro", creds: {} }, creds: {}, origin: "https://app.example.test", demo: true } as unknown as AgentCtx;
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

test("get_scan shows the agent the heatmap as an image, with its links, instead of the grid in digits", async () => {
  const db = memoryDb();
  const business = SAMPLE_BUSINESSES[0];
  const grid = { shape: "square" as const, size: 7, spacing: 0.5, unit: "mi" as const, center: { lat: business.lat, lng: business.lng }, disabled: [] };
  const scan = newScan({ id: "scan7", runId: "scan7", business, keyword: "emergency plumber", grid, depth: 20, zoom: 13, provider: "mock", device: "mobile" });
  await scanUpsert(db, "org", finishScan(mergeResults(scan, mockRank({ business, keyword: scan.keyword, points: activePoints(grid), depth: 20 })))).run();
  await db.prepare("UPDATE scans SET share_token = ?1 WHERE id = 'scan7'").bind("S".repeat(32)).run();
  // The image's fonts, as the Worker's static assets would serve them.
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => new Response(readFileSync(new URL(`../public${new URL(String(input)).pathname}`, import.meta.url)))) as typeof fetch;
  try {
    const { content } = await call<{ content: { type: string; text?: string; data?: string; mimeType?: string }[] }>("tools/call", { name: "get_scan", arguments: { id: "scan7" } }, db);
    assert.deepEqual(
      content.map((c) => c.type),
      ["text", "image"],
    );
    const [text, image] = content;
    assert.equal(image.mimeType, "image/png");
    assert.ok(image.data?.startsWith("iVBORw0KGgo"), "base64 PNG");
    assert.ok(Buffer.from(image.data!, "base64").byteLength > 20_000);
    assert.match(text.text!, /Heatmap image \(attached\): https:\/\/app\.example\.test\/api\/geogrid\/scans\/scan7\/heatmap\.png/);
    assert.match(text.text!, new RegExp(`Public image \\(the scan's share link is on\\): https://app\\.example\\.test/share/${"S".repeat(32)}/heatmap\\.png`));
    assert.doesNotMatch(text.text!, /Rank at each point/, "no grid in digits");
    assert.match(text.text!, /Average rank|avg/i);

    // If the image can't be drawn, the grid comes back as text.
    await db.prepare("UPDATE scans SET share_token = NULL").run();
    const quiet = console.error;
    console.error = () => {};
    const { ImageResponse } = await import("next/og");
    const draw = ImageResponse.prototype.arrayBuffer;
    ImageResponse.prototype.arrayBuffer = () => Promise.reject(new Error("no canvas"));
    try {
      const fallback = (await call<{ content: { type: string; text?: string }[] }>("tools/call", { name: "get_scan", arguments: { id: "scan7" } }, db)).content;
      assert.deepEqual(
        fallback.map((c) => c.type),
        ["text"],
      );
      assert.match(fallback[0].text!, /Rank at each point, north up/);
      assert.doesNotMatch(fallback[0].text!, /Heatmap image/);
    } finally {
      ImageResponse.prototype.arrayBuffer = draw;
      console.error = quiet;
    }
  } finally {
    globalThis.fetch = realFetch;
  }
});

/** A request to the MCP route itself, as a client sends it, with no key unless `headers` adds one. */
const toRoute = (body: unknown, headers: Record<string, string> = {}, path = "/mcp") =>
  POST(new Request(`https://app.example.test${path}`, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) }));
const answer = async (res: Response) => {
  const text = await res.text();
  return JSON.parse(/^data: (.*)$/m.exec(text)?.[1] ?? text);
};
type Listed = { name: string; annotations: unknown }[];

test("without a key, a client can do the handshake and list every tool, as a workspace with a key sees them", async () => {
  const init = await toRoute({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "directory", version: "1" } } });
  assert.equal(init.status, 200);
  assert.equal(init.headers.get("Cache-Control"), "no-store");
  assert.ok(init.headers.get("Access-Control-Allow-Origin"), "CORS, as with a key");
  const { result } = await answer(init);
  assert.equal(result.serverInfo.name, "heatmapseo");
  assert.match(result.instructions, /^HeatmapSEO is a local SEO platform/);
  assert.equal((await toRoute({ jsonrpc: "2.0", method: "notifications/initialized" })).status, 202);
  assert.deepEqual((await answer(await toRoute({ jsonrpc: "2.0", id: 2, method: "ping" }))).result, {});

  const listed: Listed = (await answer(await toRoute({ jsonrpc: "2.0", id: 3, method: "tools/list" }))).result.tools;
  assert.deepEqual(listed, (await call<{ tools: Listed }>("tools/list", {})).tools, "the same list, annotations and all, that a key gets");
  assert.ok(listed.length > 20 && listed.every((t) => t.annotations));
  assert.ok(!listed.some((t) => t.name === "set_portal_domain"), "the portal domain tools follow the CF_SAAS settings");
  const withThem: Listed = await withDomains(async () => (await answer(await toRoute({ jsonrpc: "2.0", id: 4, method: "tools/list" }))).result.tools);
  assert.ok(withThem.some((t) => t.name === "set_portal_domain"));

  // There are no prompts or resources: the same "method not found" a key gets, not a 401.
  for (const method of ["prompts/list", "resources/list"]) {
    const res = await toRoute({ jsonrpc: "2.0", id: 5, method });
    assert.equal(res.status, 200, method);
    assert.equal((await answer(res)).error.code, -32601, method);
  }

  // The 2026-07-28 revision's handshake.
  const meta = { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientInfo": { name: "directory", version: "1" }, "io.modelcontextprotocol/clientCapabilities": {} };
  const modern = { "MCP-Protocol-Version": "2026-07-28" };
  const discover = await toRoute({ jsonrpc: "2.0", id: 6, method: "server/discover", params: { _meta: meta } }, { ...modern, "Mcp-Method": "server/discover" });
  assert.equal(discover.status, 200);
  assert.ok((await answer(discover)).result.capabilities.tools);
  const modernList = await toRoute({ jsonrpc: "2.0", id: 7, method: "tools/list", params: { _meta: meta } }, { ...modern, "Mcp-Method": "tools/list" });
  assert.equal((await answer(modernList)).result.tools.length, listed.length);
});

test("without a key, a tool call or anything else gets the 401 that asks for one", async () => {
  const refused = async (res: Response, what: string) => {
    assert.equal(res.status, 401, what);
    assert.match(res.headers.get("WWW-Authenticate") ?? "", /^Bearer realm=/, what);
    assert.match((await answer(res)).error.message, /Settings → API keys/, what);
  };
  const list = { jsonrpc: "2.0", id: 1, method: "tools/list" };
  const callTool = { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "list_scans", arguments: {} } };
  await refused(await toRoute(callTool), "tools/call");
  await refused(await toRoute([list, callTool]), "a batch with a call in it");
  await refused(await toRoute({ jsonrpc: "2.0", id: 3, method: "completion/complete", params: {} }), "any other method");
  await refused(await toRoute({ jsonrpc: "2.0", id: 4, result: {} }), "a response, not a request");
  await refused(await toRoute([]), "an empty batch");
  await refused(await toRoute("not json"), "not JSON");
  await refused(await toRoute({ ...list, params: { pad: "x".repeat(70_000) } }), "more than a list request needs");
  // Credentials that aren't a valid key are refused, even for the list.
  await refused(await toRoute(list, { Authorization: "Bearer nope" }), "a key of the wrong shape");
  await refused(await toRoute(list, { Authorization: `Basic ${btoa("anyone:password")}` }), "the site password");
  await refused(await toRoute(list, {}, "/mcp?key=wrong"), "a wrong key in the URL");
  await refused(await GET(new Request("https://app.example.test/mcp")), "GET");
});

test("the keyless server has no workspace: a tool called on it only says a key is needed", async () => {
  const res = await mcpHandler(null).fetch(new Request("https://app.example.test/mcp", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "get_budget", arguments: {} } }) }));
  const { result } = await answer(res);
  assert.deepEqual(result, { isError: true, content: [{ type: "text", text: KEY_NEEDED }] });
});

test("only the handshake and the lists count as keyless", () => {
  for (const method of ["initialize", "notifications/initialized", "ping", "server/discover", "tools/list", "prompts/list", "resources/list", "resources/templates/list"]) assert.ok(keylessRequest({ jsonrpc: "2.0", id: 1, method }), method);
  assert.ok(keylessRequest([{ method: "initialize" }, { method: "tools/list" }]));
  for (const body of [{ method: "tools/call" }, [{ method: "tools/list" }, { method: "tools/call" }], [], {}, null, "tools/list", { method: 1 }, { id: 1, result: {} }]) assert.equal(keylessRequest(body), false, JSON.stringify(body));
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

test("run_geogrid can centre the grid off the business and add a 3-pack scan per keyword, and schedule_scan repeats both", async () => {
  const db = memoryDb();
  const business = { id: "biz-1", name: "Radiant Plumbing", lat: 30.27, lng: -97.74 };
  const args = { business, keywords: ["plumber", "drain cleaning"], gridSize: 3, spacing: 1, depth: 50, localPack: true, center: { lat: 30.5083, lng: -97.6789 } };
  const ran = (await call<{ content: { text: string }[]; isError?: boolean }>("tools/call", { name: "run_geogrid", arguments: { ...args, maxCostUsd: 1 } }, db));
  assert.ok(!ran.isError, ran.content[0].text);
  const { results } = await db.prepare("SELECT data FROM scans").all<{ data: string }>();
  const scans = results.map((r) => JSON.parse(r.data) as { id: string; keyword: string; source?: string; depth: number; grid: { center: { lat: number; lng: number } } });
  assert.equal(scans.length, 4, "two keywords × Maps and the 3-pack");
  assert.deepEqual(scans.map((s) => `${s.keyword}|${s.source}|${s.depth}`).sort(), ["drain cleaning|maps|50", "drain cleaning|pack|10", "plumber|maps|50", "plumber|pack|10"]);
  assert.ok(scans.every((s) => s.grid.center.lat === 30.5083 && s.grid.center.lng === -97.6789), "centred where asked, not on the business");

  const pack = scans.find((s) => s.keyword === "plumber" && s.source === "pack")!;
  const scheduled = (await call<{ content: { text: string }[]; isError?: boolean }>("tools/call", { name: "schedule_scan", arguments: { scanId: pack.id, maxCostUsd: 1 } }, db));
  assert.ok(!scheduled.isError, scheduled.content[0].text);
  assert.match(scheduled.content[0].text, /on Google Maps \+ 3-pack/);
  const rule = (await db.prepare("SELECT sources, depth FROM schedules").first<{ sources: string; depth: number }>())!;
  assert.deepEqual(JSON.parse(rule.sources), ["maps", "pack"]);
  assert.equal(rule.depth, 50, "the run's Maps depth, not the 3-pack's 10");
});
