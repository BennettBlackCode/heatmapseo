/**
 * The MCP server: every live tool in tools/registry.ts, as tools an agent can call.
 *
 * Built with the official TypeScript SDK's `createMcpHandler`: stateless
 * Streamable HTTP, one fresh server per request, nothing held between
 * requests, so it needs no Durable Object and runs inside the same Worker as
 * the app. It answers the 2026-07-28 revision and, through the SDK's stateless
 * fallback, clients still on the 2025 handshake. Responses are plain JSON
 * (`responseMode: "json"`): no tool here streams progress.
 *
 * Adding a tool to agents: write its adapter (see ./geogrid.ts, ./gbp-audit.ts)
 * and add it to ADAPTERS under its registry id. It is offered once the registry
 * marks the tool "live".
 */
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { CfWorkerJsonSchemaValidator } from "@modelcontextprotocol/server/validators/cf-worker";
import { z } from "zod";
import { fmtUsd } from "@/tools/geogrid/grid";
import { getProvider } from "@/tools/geogrid/providers";
import { tools as registry } from "@/tools/registry";
import { dataForSeoAccount } from "../account";
import { plansOn } from "../billing-env";
import { saasReady } from "../portal-domains";
import { saasEnv } from "../saas-env";
import { capMessage, charge, LOOKUP_TOOL, lookupUsd, monthKey, readBudget, SpendCapError, spendSummary } from "../spend";
import { aiVisibilityTools } from "./ai-visibility";
import { citationTools } from "./citations";
import { clientTools, portalDomainTools } from "./clients";
import { gbpAuditTools } from "./gbp-audit";
import { geogridTools } from "./geogrid";
import { reviewsTools } from "./reviews";
import { DEMO_NOTE, line, tool, ToolError, type AgentCtx, type McpTool } from "./tool";

/** Registry id → that tool's MCP tools. A live tool with no entry here is simply not offered to agents yet. */
const ADAPTERS: Record<string, McpTool[]> = {
  geogrid: geogridTools,
  "gbp-audit": gbpAuditTools,
  "ai-visibility": aiVisibilityTools,
  reviews: reviewsTools,
  citations: citationTools,
};

const findBusiness = tool({
  name: "find_business",
  title: "Find a business",
  description: "Looks a business up on Google Maps and returns matching listings with the fields every other tool needs (id, name, address, lat, lng, placeId). Costs about $0.002 per search on real data. Accepts a name (add the city), a Google Maps link, a Place ID, a CID, or \"lat,lng\". Several listings can match one name, and scans are centred on the listing given.",
  shape: {
    query: z.string().min(2).max(600).describe('E.g. "Radiant Plumbing Austin TX", a Maps URL, or a Place ID.'),
    near: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).optional().describe("Search around this point instead of the whole country."),
  },
  // Each search is paid for again.
  readOnly: false,
  destructive: false,
  idempotent: false,
  openWorld: true,
  handler: async (args, ctx) => {
    const provider = getProvider(ctx.creds);
    const usd = ctx.demo ? 0 : lookupUsd(args.query);
    if (usd) {
      const refused = capMessage(await readBudget(ctx.db, ctx.payer), usd);
      if (refused) throw new SpendCapError(refused);
    }
    const found = await provider.searchBusinesses(args.query, args.near);
    await charge(ctx.db, ctx.org, LOOKUP_TOOL, monthKey(), usd);
    if (!found.length) return "No listing matched. Try the exact name with the city, or paste the business's Google Maps link.";
    return [`${found.length} listing${found.length === 1 ? "" : "s"}. Pass the chosen object unchanged as \`business\`.${ctx.demo ? ` ${DEMO_NOTE}` : ""}`, ...found.map((b) => JSON.stringify({ id: b.id, name: b.name, address: b.address, lat: b.lat, lng: b.lng, placeId: b.placeId, cid: b.cid, rating: b.rating, reviews: b.reviews, category: b.category }))].join("\n");
  },
});

const getBudget = tool({
  name: "get_budget",
  title: "Spend and budget",
  description: "Free. What has been spent on DataForSEO this calendar month (UTC) by tool, the monthly cap and what is left under it, and the DataForSEO account balance.",
  shape: {},
  openWorld: true,
  handler: async (_args, ctx) => {
    const [budget, summary] = await Promise.all([readBudget(ctx.db, ctx.payer), spendSummary(ctx.db, ctx.org)]);
    const out = [`Spent this month: ${fmtUsd(summary.monthUsd)}`];
    for (const t of summary.tools) out.push(`- ${line(registry.find((r) => r.id === t.tool)?.name ?? (t.tool === LOOKUP_TOOL ? "Business lookups" : t.tool), fmtUsd(t.usd), t.tool === LOOKUP_TOOL ? null : `${t.runs} run${t.runs === 1 ? "" : "s"}`)}`);
    if (budget.pendingUsd > 0) out.push(`Queued and not billed yet: about ${fmtUsd(budget.pendingUsd)}`);
    out.push(budget.capUsd === null ? "Monthly cap: none set." : `Monthly cap: ${fmtUsd(budget.capUsd)}, ${fmtUsd(Math.max(0, budget.capUsd - budget.spentUsd - budget.pendingUsd))} left. A run that would pass it is refused.`);
    if (ctx.demo || !ctx.dataforseo) out.push(DEMO_NOTE);
    else {
      try {
        out.push(`DataForSEO balance: ${fmtUsd((await dataForSeoAccount(ctx.dataforseo.login, ctx.dataforseo.password)).balanceUsd)}`);
      } catch (e) {
        out.push(`DataForSEO balance: unavailable (${e instanceof Error ? e.message : "request failed"})`);
      }
    }
    return out.join("\n");
  },
});

/**
 * Every MCP tool this deployment offers: the shared ones, then each live registry tool's. The portal domain tools
 * only where custom portal domains are set up (`domains`, the CF_SAAS_* settings).
 */
export function agentTools(domains = saasReady(saasEnv())): McpTool[] {
  return [findBusiness, getBudget, ...clientTools, ...(domains ? portalDomainTools : []), ...registry.filter((t) => t.status === "live").flatMap((t) => ADAPTERS[t.id] ?? [])];
}

/**
 * What the server tells agents first. `plans`: the hosted app. A self-host has no add-on to buy, so its agents
 * aren't told about one. `domains`: custom portal domains are set up, so the portal domain tools are offered.
 */
const instructions = (plans: boolean, domains: boolean) => [
  "HeatmapSEO is a local SEO platform: Google Maps rank tracking on a geo-grid, Google Business Profile audits, AI visibility, citations and reviews against competitors.",
  "Money: every run_* tool spends the workspace's DataForSEO credit. Always call the matching estimate_* tool first, tell the user the cost in dollars, and pass the amount they agreed to as maxCostUsd. Never raise maxCostUsd on your own to get past a refusal. get_budget shows this month's spend and the cap.",
  "The agency's clients are listed by list_clients; get_client gives a client's business object (pass it unchanged as `business`) and its scans, checks and audits.",
  `Each client has a portal: a live report page for the client, whose link (portal.url) the agency sends them. add_client adds a client with its portal on; get_client_portal and update_client_portal read and change what it shows.${domains ? ` ${plans ? "With the White-label portal add-on, the agency" : "The agency"} can put every client's portal on its own domain (one per workspace): get_portal_domain, set_portal_domain, remove_portal_domain.` : ""}`,
  "Start with find_business, and confirm the listing before spending. Check list_scans and list_gbp_audits before buying something that already exists.",
  "Reviews (run_reviews) compares how fast a business gets Google reviews against up to 5 competitors; pass the competitors get_scan or get_gbp_audit listed.",
  "Geo-grid scans are queued: run_geogrid returns scan ids at once and results arrive a few minutes later through get_scan.",
  "Read a scan with its heatmap image: a rank that falls away with distance is normal proximity bias; a business missing right next to its own address points at the listing itself (category, suspension, wrong pin).",
].join("\n");

/** What a call without a key is told. The route answers such calls with a 401 before they get here (KEYLESS_METHODS). */
export const KEY_NEEDED = "Sign in to HeatmapSEO to call tools, or send an API key (Settings → API keys) as: Authorization: Bearer <key>";

/** `ctx`: the workspace the caller's key or sign-in opened. Null for a caller who may list the tools but not call one: `refusal` says why. */
function register(server: McpServer, t: McpTool, ctx: AgentCtx | null, refusal: string) {
  server.registerTool(
    t.name,
    { title: t.title, description: t.selfhostDescription && !plansOn() ? t.selfhostDescription : t.description, inputSchema: z.object(t.shape), annotations: t.annotations },
    async (args) => {
      if (!ctx) return { isError: true, content: [{ type: "text" as const, text: refusal }] };
      try {
        const out = await t.handler(args, ctx);
        if (typeof out === "string") return { content: [{ type: "text" as const, text: out }] };
        return { content: [{ type: "text" as const, text: out.text }, ...out.images.map((i) => ({ type: "image" as const, data: i.data, mimeType: i.mimeType }))] };
      } catch (e) {
        // Refusals (cost ceiling, monthly cap, bad input) are the tool's answer. Anything else is logged and summarised.
        const expected = e instanceof ToolError || e instanceof SpendCapError;
        if (!expected) console.error(`[mcp] ${t.name}`, e);
        return { isError: true, content: [{ type: "text" as const, text: expected ? (e as Error).message : `${t.name} failed: ${e instanceof Error ? e.message : "unexpected error"}` }] };
      }
    },
  );
}

/** Who this server is, as clients see it on initialize. server.json (the MCP Registry listing) says the same: tests/mcp.test.ts keeps them in step. */
const SERVER_INFO = {
  name: "heatmapseo",
  title: "HeatmapSEO",
  version: "1.0.0",
  description: "Google Maps rank heatmaps, GBP audits, citations, reviews and AI visibility for local SEO agencies.",
  websiteUrl: "https://heatmapseo.com",
  icons: [{ src: "https://raw.githubusercontent.com/BennettBlackCode/heatmapseo/main/.github/assets/logo-512.png", mimeType: "image/png", sizes: ["512x512"] }],
};

/**
 * What a client may ask with no key at all: the handshake, who this server is, and the lists of what it offers. That
 * lets MCP directories (and a client before its key is set up) show the tools. Every tool call needs a key. There are
 * no prompts or resources, so those lists are empty, as they are with a key.
 */
export const KEYLESS_METHODS: ReadonlySet<string> = new Set(["initialize", "notifications/initialized", "ping", "server/discover", "tools/list", "prompts/list", "resources/list", "resources/templates/list"]);

/** True when a request body (one JSON-RPC message, or a batch) asks only for KEYLESS_METHODS. */
export function keylessRequest(body: unknown): boolean {
  const messages = Array.isArray(body) ? body : [body];
  return messages.length > 0 && messages.every((m) => typeof m === "object" && m !== null && typeof (m as { method?: unknown }).method === "string" && KEYLESS_METHODS.has((m as { method: string }).method));
}

/**
 * A handler for one MCP request. `ctx` is what the caller's API key was checked against. Null for a caller with no
 * key (KEYLESS_METHODS only): the same server and tool list, with no workspace behind it and nothing read from the
 * database. Null with a `refusal` for someone signed in whose plan has no agents: each tool call answers with it.
 */
export function mcpHandler(ctx: AgentCtx | null, refusal = KEY_NEEDED) {
  return createMcpHandler(
    () => {
      const domains = saasReady(saasEnv());
      const server = new McpServer(SERVER_INFO, { instructions: instructions(plansOn(), domains), jsonSchemaValidator: new CfWorkerJsonSchemaValidator() });
      for (const t of agentTools(domains)) register(server, t, ctx, refusal);
      return server;
    },
    { responseMode: "json", onerror: (e) => console.warn("[mcp]", e.message) },
  );
}
