import assert from "node:assert/strict";
import { test } from "node:test";
import { agentTools, mcpHandler } from "../lib/server/mcp/server";
import type { AgentCtx } from "../lib/server/mcp/tool";

const tools = agentTools();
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

test("an MCP client sees the annotations in tools/list", async () => {
  const ctx = { db: {}, org: "org", payer: { id: "org", plan: "pro", creds: {} }, creds: {}, origin: "https://app.example.test", demo: true } as unknown as AgentCtx;
  const res = await mcpHandler(ctx).fetch(
    new Request("https://app.example.test/mcp", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }) }),
    { authInfo: { token: "", clientId: "key", scopes: [] } },
  );
  assert.equal(res.status, 200);
  const text = await res.text();
  const body = JSON.parse(/^data: (.*)$/m.exec(text)?.[1] ?? text) as { result: { tools: { name: string; annotations: unknown }[] } };
  assert.deepEqual(Object.fromEntries(body.result.tools.map((t) => [t.name, t.annotations])), Object.fromEntries(tools.map((t) => [t.name, t.annotations])));
});
