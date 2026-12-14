/**
 * Clients for agents: who the agency works for, the latest numbers for each, and
 * each client's portal (the report page the client gets a link to). A client's
 * history is found by its business id, the same key scans, audits and AI checks
 * are stored under. Adding a client turns its portal on.
 */
import { z } from "zod";
import { scanMetrics } from "@/tools/geogrid/grid";
import { fromSummary, type ScanSummary } from "@/tools/geogrid/scan";
import type { AiRun } from "@/tools/ai-visibility/types";
import type { AuditSummary } from "@/tools/gbp-audit/types";
import type { Client } from "@/lib/clients/types";
import { PortalInputError, SECTIONS } from "@/lib/clients/portal";
import { addClientWithPortal, changePortal, clientPortal, portalLinks, type PortalView } from "../client-api";
import { plansOn } from "../billing-env";
import { ClientInputError, getClient, listClients, updateClient } from "../clients";
import { DomainInputError, getDomain, hasDomainAddon, removeDomain, setDomain, type PortalDomain } from "../portal-domains";
import { saasEnv } from "../saas-env";
import type { D1 } from "../db";
import { line, tool, ToolError, type AgentCtx, type McpTool } from "./tool";

const NO_TABLE = "Clients aren't stored on this server yet (migration 0006 isn't applied). Apply the D1 migrations.";
const day = (iso: string) => iso.slice(0, 10);
const pct = (v: number) => `${Math.round(v * 100)}%`;

async function clientsOrThrow<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    if (e instanceof Error && /no such table/i.test(e.message)) throw new ToolError(NO_TABLE);
    throw e;
  }
}

/** Rows for one business from a table keyed by business_key, newest first. Tables a deployment lacks give nothing. */
async function rows<T>(db: D1, sql: string, org: string, id: string): Promise<T[]> {
  try {
    return (await db.prepare(sql).bind(id, org).all<T>()).results;
  } catch {
    return [];
  }
}

async function history(db: D1, org: string, id: string) {
  const [scans, audits, runs] = await Promise.all([
    rows<{ summary: string }>(db, "SELECT summary FROM scans WHERE business_key = ?1 AND org_id = ?2 ORDER BY created_at DESC LIMIT 200", org, id),
    rows<{ summary: string }>(db, "SELECT summary FROM gbp_audits WHERE business_key = ?1 AND org_id = ?2 ORDER BY created_at DESC LIMIT 50", org, id),
    rows<{ data: string }>(db, "SELECT data FROM ai_runs WHERE business_key = ?1 AND org_id = ?2 ORDER BY created_at DESC LIMIT 50", org, id),
  ]);
  return {
    scans: scans.map((r) => fromSummary(JSON.parse(r.summary) as ScanSummary)),
    audits: audits.map((r) => JSON.parse(r.summary) as AuditSummary),
    runs: runs.map((r) => JSON.parse(r.data) as AiRun),
  };
}

const clientUrl = (ctx: AgentCtx, id: string) => `${ctx.origin}/clients/${encodeURIComponent(id)}`;

function headline(c: Client, h: Awaited<ReturnType<typeof history>>) {
  const latestByKeyword = new Map<string, (typeof h.scans)[number]>();
  for (const s of h.scans) if (!latestByKeyword.has(s.keyword)) latestByKeyword.set(s.keyword, s);
  const ranks = [...latestByKeyword.values()].map((s) => scanMetrics(s).avgRank).filter((v): v is number => v != null);
  const ai = h.runs.find((r) => r.metrics?.score != null);
  return line(
    c.business.name,
    c.label,
    ranks.length ? `avg rank ${(ranks.reduce((a, b) => a + b, 0) / ranks.length).toFixed(1)} over ${ranks.length} keyword${ranks.length === 1 ? "" : "s"}` : "no scans",
    ai ? `AI visibility ${pct(ai.metrics!.score!)}` : "no AI checks",
    h.audits[0] ? `GBP score ${h.audits[0].score}` : "no audits",
  );
}

const listClientsTool = tool({
  name: "list_clients",
  title: "List clients",
  description: "Free. The businesses this agency works for, each with its business id (pass it to get_client, or as business.id to other tools), its latest average geo-grid rank, AI visibility and GBP audit score, and its portal link.",
  shape: { name: z.string().max(200).optional().describe("Only clients whose name contains this.") },
  handler: async (args, ctx) => {
    const all = await clientsOrThrow(() => listClients(ctx.db, ctx.org));
    const needle = args.name?.trim().toLowerCase();
    const clients = needle ? all.filter((c) => c.business.name.toLowerCase().includes(needle)) : all;
    if (!clients.length) return all.length ? "No client matches." : "No clients yet. They are added on the Clients page.";
    const links = await portalLinks(ctx.db, ctx.org, ctx.origin);
    const out = ["id · name · label · average rank · AI visibility · GBP score · portal"];
    for (const c of clients) {
      const p = links.get(c.id);
      out.push(`${c.id} · ${headline(c, await history(ctx.db, ctx.org, c.id))} · ${p?.url ? `${p.on ? "" : "off: "}${p.url}` : "no portal"}`);
    }
    return out.join("\n");
  },
});

const getClientTool = tool({
  name: "get_client",
  title: "Read a client",
  description: "Free. One client: its business (the object other tools take as `business`), label and note, every keyword with its latest geo-grid rank, its AI visibility checks and its GBP audits, newest first, with ids for get_scan and the other readers.",
  shape: { id: z.string().min(1).max(300).describe("The client's business id, from list_clients.") },
  handler: async (args, ctx) => {
    const c = await clientsOrThrow(() => getClient(ctx.db, ctx.org, args.id));
    if (!c) throw new ToolError(`There is no client ${args.id}. list_clients shows the ones that exist.`);
    const h = await history(ctx.db, ctx.org, c.id);
    const portal = await clientPortal(ctx.db, ctx.org, c.id, ctx.origin);
    const out = [headline(c, h), `Page: ${clientUrl(ctx, c.id)}`, portalLine(portal), `business: ${JSON.stringify(c.business)}`];
    if (c.note) out.push(`Note: ${c.note}`);
    const seen = new Set<string>();
    const keywords = h.scans.filter((s) => !seen.has(s.keyword) && seen.add(s.keyword));
    out.push("", keywords.length ? "Keywords (latest scan · average rank · top-3 share · scans):" : "No geo-grid scans.");
    for (const s of keywords) {
      const m = scanMetrics(s);
      out.push(`- ${line(`"${s.keyword}"`, s.id, day(s.createdAt), m.avgRank == null ? "–" : m.avgRank.toFixed(1), m.n ? pct(m.solv) : null, `${h.scans.filter((x) => x.keyword === s.keyword).length} scans`)}`);
    }
    out.push("", h.runs.length ? "AI visibility checks (id · date · score · prompts):" : "No AI visibility checks.");
    for (const r of h.runs.slice(0, 10)) out.push(`- ${line(r.id, day(r.createdAt), r.metrics?.score == null ? r.status : pct(r.metrics.score), `${r.prompts.length} prompts`)}`);
    out.push("", h.audits.length ? "GBP audits (id · date · score · competitor average · gaps):" : "No GBP audits.");
    for (const a of h.audits.slice(0, 10)) out.push(`- ${line(a.id, day(a.createdAt), a.score, a.rivalScore, `${a.fixes} gaps`)}`);
    return out.join("\n");
  },
});

const portalLine = (p: PortalView) => (p.url ? `Portal (${p.on ? "on" : "off"}): ${p.url}` : "Portal: never turned on (update_client_portal with on: true makes its link).");

/** The portal as an agent reads it: the link first, then the settings as JSON. */
const portalText = (p: PortalView) => [portalLine(p), `portal: ${JSON.stringify(p)}`].join("\n");

async function clientOrThrow(ctx: AgentCtx, id: string) {
  const c = await clientsOrThrow(() => getClient(ctx.db, ctx.org, id));
  if (!c) throw new ToolError(`There is no client ${id}. list_clients shows the ones that exist.`);
  return c;
}

const business = z
  .object({ id: z.string().min(1).max(300), name: z.string().min(1).max(300), lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) })
  .passthrough()
  .describe("The listing object find_business returned, passed unchanged.");

const addClientTool = tool({
  name: "add_client",
  title: "Add a client",
  description:
    "Free. Adds a business to the agency's clients and turns its client portal on. Returns the client and its portal: `portal.url` is the link to send the client; it always shows their newest scans. Adding a business that is already a client refreshes its details and leaves its portal as it was. Get the business from find_business first.",
  shape: {
    business,
    label: z.string().max(60).optional().describe('A short tag, e.g. "Retainer".'),
    note: z.string().max(2000).optional().describe("A note only the agency's team sees."),
  },
  // Adding a client again only refreshes the listing's details; its label, note and portal stay.
  readOnly: false,
  destructive: false,
  idempotent: true,
  openWorld: false,
  handler: async (args, ctx) => {
    try {
      const { client, created, portal } = await clientsOrThrow(() => addClientWithPortal(ctx.db, ctx.org, args, ctx.origin));
      return [`${created ? "Added" : "Already a client, details refreshed:"} ${client.business.name} (id ${client.id}).`, `Page: ${clientUrl(ctx, client.id)}`, portalText(portal)].join("\n");
    } catch (e) {
      if (e instanceof ClientInputError) throw new ToolError(e.message);
      throw e;
    }
  },
});

const updateClientTool = tool({
  name: "update_client",
  title: "Change a client",
  description: 'Free. Changes a client\'s label or note. "" clears one. For what the client\'s portal shows, use update_client_portal.',
  shape: {
    id: z.string().min(1).max(300).describe("The client's business id, from list_clients."),
    label: z.string().max(60).optional(),
    note: z.string().max(2000).optional(),
  },
  // Overwrites or clears the label and note.
  readOnly: false,
  destructive: true,
  idempotent: true,
  openWorld: false,
  handler: async (args, ctx) => {
    await clientOrThrow(ctx, args.id);
    try {
      const c = await updateClient(ctx.db, ctx.org, args.id, { label: args.label, note: args.note });
      return `Saved. ${line(c!.business.name, c!.label ? `label "${c!.label}"` : "no label", c!.note ? "has a note" : "no note")}`;
    } catch (e) {
      if (e instanceof ClientInputError) throw new ToolError(e.message);
      throw e;
    }
  },
});

const getPortalTool = tool({
  name: "get_client_portal",
  title: "Read a client's portal",
  description: `Free. A client's portal: whether it is on, its link, and what it shows (sections: ${SECTIONS.join(", ")}; hiddenKeywords; past: older scans can be viewed; pdf: a Download PDF button). \`keywords\` lists the client's keywords that can be hidden.`,
  shape: { id: z.string().min(1).max(300).describe("The client's business id, from list_clients.") },
  handler: async (args, ctx) => {
    await clientOrThrow(ctx, args.id);
    return portalText(await clientPortal(ctx.db, ctx.org, args.id, ctx.origin));
  },
});

const updatePortalTool = tool({
  name: "update_client_portal",
  title: "Change a client's portal",
  description:
    "Free. Changes what a client's portal shows, or turns it on or off. Only the fields given change. Turning it off keeps the link: it shows \"This report is off\" until it is turned on again. newLink: true gives the portal a new address and the old one stops working, so only do that when the user asks. Changes show on the portal at once.",
  shape: {
    id: z.string().min(1).max(300).describe("The client's business id, from list_clients."),
    on: z.boolean().optional().describe("Portal on or off."),
    sections: z
      .object(Object.fromEntries(SECTIONS.map((s) => [s, z.boolean().optional()])) as Record<(typeof SECTIONS)[number], z.ZodOptional<z.ZodBoolean>>)
      .partial()
      .optional()
      .describe("Switch sections on or off: heatmaps, trend (rank over 12 weeks), audit (GBP audit), reviews, citations, ai (AI visibility), rivals (top competitors). At least one besides rivals stays on."),
    hiddenKeywords: z.array(z.string().max(200)).max(200).optional().describe("The full list of keywords to keep off the portal (replaces the current list). [] shows them all."),
    past: z.boolean().optional().describe("Let the client look back at older scans."),
    pdf: z.boolean().optional().describe("Show a Download PDF button."),
    newLink: z.boolean().optional().describe("Give the portal a new address. The old link stops working."),
  },
  // Can turn a portal off, and newLink kills the old link and makes a new one on every call.
  readOnly: false,
  destructive: true,
  idempotent: false,
  openWorld: false,
  handler: async (args, ctx) => {
    await clientOrThrow(ctx, args.id);
    const { id, ...patch } = args;
    const clean = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
    if (!Object.keys(clean).length) throw new ToolError("Nothing to change. Pass on, sections, hiddenKeywords, past, pdf or newLink.");
    try {
      return `Saved.\n${portalText(await changePortal(ctx.db, ctx.org, id, clean, ctx.origin))}`;
    } catch (e) {
      if (e instanceof PortalInputError) throw new ToolError(e.message);
      throw e;
    }
  },
});

/** The app's own host, where client links live without a custom domain (app.heatmapseo.com on the hosted app). */
const hostOf = (origin: string) => {
  try {
    return new URL(origin).host;
  } catch {
    return "the app's own domain";
  }
};

/** Only offered where custom portal domains are set up (the CF_SAAS_* settings): see portalDomainTools. */
const domainText = (addon: boolean, d: PortalDomain | null, origin: string) => {
  if (!addon && !d) return `No custom domain. It comes with the White-label portal add-on ($20/mo), which the workspace's owner adds in Settings → Billing. Until then client links are on ${hostOf(origin)}.`;
  // A self-host sells no add-on: there the domain is simply part of the portal.
  if (!d) return `${plansOn() ? "The add-on is on, but no" : "No"} domain is set. Use set_portal_domain with a subdomain the agency owns, like reports.theiragency.com.`;
  const out = [`Domain: ${d.hostname} (${d.status})`, d.status === "active" ? `Client links are ${d.base}/<link>.` : d.detail ?? ""];
  if (d.status !== "active") out.push(`DNS record to add at the agency's DNS host: ${d.dns.type} ${d.dns.name} → ${d.dns.target}`);
  if (!addon) out.push("The add-on is off, so the domain isn't serving portals.");
  out.push(`domain: ${JSON.stringify(d)}`);
  return out.filter(Boolean).join("\n");
};

const getDomainTool = tool({
  name: "get_portal_domain",
  title: "Read the portal domain",
  description: "Free. The agency's white-label portal domain (one for the whole workspace, not per client): its status (pending until DNS and SSL are ready, then active), the DNS record to add, and whether the White-label portal add-on is on. Once active, every client's portal link is on this domain.",
  selfhostDescription: "Free. The agency's white-label portal domain (one for the whole workspace, not per client): its status (pending until DNS and SSL are ready, then active) and the DNS record to add. Once active, every client's portal link is on this domain.",
  shape: {},
  openWorld: true, // a pending domain's status comes from Cloudflare
  handler: async (_args, ctx) => {
    const env = saasEnv();
    const [addon, d] = await Promise.all([hasDomainAddon(ctx.db, ctx.org), getDomain(ctx.db, env, ctx.org)]);
    return domainText(addon, d, ctx.origin);
  },
});

const setDomainTool = tool({
  name: "set_portal_domain",
  title: "Set the portal domain",
  description:
    "Free (needs the White-label portal add-on, $20/mo). Sets the agency's own domain for client portals, e.g. reports.theiragency.com: a subdomain they own, one per workspace. Replaces any domain set before. Tell the user to add the DNS record in the answer (a CNAME); it goes live a few minutes after that, and get_portal_domain shows when. Setting the same domain again checks it now.",
  selfhostDescription:
    "Free. Sets the agency's own domain for client portals, e.g. reports.theiragency.com: a subdomain they own, one per workspace. Replaces any domain set before. Tell the user to add the DNS record in the answer (a CNAME); it goes live a few minutes after that, and get_portal_domain shows when. Setting the same domain again checks it now.",
  shape: { hostname: z.string().min(4).max(253).describe("A subdomain the agency owns, like reports.theiragency.com.") },
  // Replaces any domain set before, so links on the old one stop working. The same domain again only re-checks it.
  readOnly: false,
  destructive: true,
  idempotent: true,
  openWorld: true,
  handler: async (args, ctx) => {
    const env = saasEnv();
    try {
      const d = await setDomain(ctx.db, env, ctx.org, args.hostname);
      return domainText(await hasDomainAddon(ctx.db, ctx.org), d, ctx.origin);
    } catch (e) {
      if (e instanceof DomainInputError) throw new ToolError(e.message);
      throw e;
    }
  },
});

const removeDomainTool = tool({
  name: "remove_portal_domain",
  title: "Remove the portal domain",
  description: "Free. Removes the agency's portal domain. Client links go back to the app's own domain, so links already sent on the old domain stop working. Only do this when the user asks.",
  shape: {},
  readOnly: false,
  destructive: true,
  idempotent: true,
  openWorld: true,
  handler: async (_args, ctx) => {
    await removeDomain(ctx.db, saasEnv(), ctx.org);
    return `Removed. Client portal links are on ${hostOf(ctx.origin)} again.`;
  },
});

export const clientTools: McpTool[] = [listClientsTool, getClientTool, addClientTool, updateClientTool, getPortalTool, updatePortalTool];

/** The agency's own portal domain. Offered only where custom portal domains are set up, since elsewhere set_portal_domain could only refuse. */
export const portalDomainTools: McpTool[] = [getDomainTool, setDomainTool, removeDomainTool];
