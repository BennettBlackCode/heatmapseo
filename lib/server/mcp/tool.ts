/**
 * How HeatmapSEO tools are described to the MCP server.
 *
 * Portions adapted from OpenSEO (https://github.com/every-app/open-seo),
 * Copyright (c) 2026 Ben Senescu, MIT License: the cost protocol below (a free
 * `estimate_*` tool, and a paid tool that takes the caller's ceiling and is
 * refused when a fresh estimate is above it) follows its MCP tools. See
 * THIRD_PARTY_NOTICES.md.
 *
 * Every registry tool that costs money is exposed through `paidTools`, which
 * gives it the same two MCP tools and the same guards:
 *
 *   estimate_<id>   free: what a run would cost
 *   run_<id>        needs `maxCostUsd`; refused when the estimate is above it, or
 *                   when it would pass the monthly spend cap (lib/server/spend.ts)
 *
 * so no tool can spend without a ceiling the caller named, and an adapter only
 * has to say what a run costs and how to do it.
 */
import type { ToolAnnotations } from "@modelcontextprotocol/server";
import { z } from "zod";
import { fmtUsd } from "@/tools/geogrid/grid";
import type { Business } from "@/tools/geogrid/types";
import type { D1 } from "../db";
import { assertBudget, type Payer } from "../spend";
import type { Creds, ScanKeys } from "../tenant";

export interface AgentCtx {
  db: D1;
  /** The workspace the API key belongs to. Every read and write is scoped to it. */
  org: string;
  /** Its id and plan, for the spend cap. */
  payer: Payer;
  /** Its provider keys. */
  creds: Creds;
  /** The keys its scans may use: included scans on the platform's first, then its own. Missing in tests: the creds' key, uncounted. */
  keys?: ScanKeys;
  /** The site's own address, for links back to results. */
  origin: string;
  /** True on demo data: nothing is billed, and results are generated samples. */
  demo: boolean;
  /** DataForSEO credentials, when not on demo data. */
  dataforseo?: { login: string; password: string };
}

/** Dollars for an agent: four decimals under ten cents, where a scan's price lives. */
export const money = (n: number) => (n > 0 && n < 0.1 ? `$${+n.toFixed(4)}` : fmtUsd(n));

/** Something the caller got wrong or isn't allowed: shown to the agent as the tool's error. */
export class ToolError extends Error {}

/** A tool's answer with pictures: the text, then images (base64 PNG) the agent sees and clients can show. */
export interface ToolOutput {
  text: string;
  images: { data: string; mimeType: "image/png" }[];
}

export interface McpTool {
  name: string;
  title: string;
  description: string;
  /** Said instead of `description` on a self-host, which has no plans or add-ons to buy (plansOn). */
  selfhostDescription?: string;
  shape: z.ZodRawShape;
  /** What the tool does to the world, as MCP clients read it (see Effects). */
  annotations: ToolAnnotations;
  handler: (args: unknown, ctx: AgentCtx) => Promise<string | ToolOutput>;
}

type Args<S extends z.ZodRawShape> = z.infer<z.ZodObject<S>>;

/**
 * What a tool does, so an MCP client knows which calls to confirm with the user.
 *
 * A read is the default. It never spends and never changes anything, though reading a run that is still
 * in progress may collect it from the provider (work already paid for, which the cron would do anyway).
 * A tool that writes or spends has no defaults and must say all three:
 *
 *   destructive   it can overwrite or remove something (a rule, a link, a domain), not only add
 *   idempotent    calling it again with the same input changes nothing more (false for anything that spends)
 *   openWorld     it reaches past the workspace's own data: Google and DataForSEO, AI models, Cloudflare
 */
type Effects = { readOnly?: true; openWorld?: boolean } | { readOnly: false; destructive: boolean; idempotent: boolean; openWorld: boolean };

function annotations(title: string, e: Effects): ToolAnnotations {
  if (e.readOnly === false) return { title, readOnlyHint: false, destructiveHint: e.destructive, idempotentHint: e.idempotent, openWorldHint: e.openWorld };
  return { title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: e.openWorld ?? false };
}

export function tool<S extends z.ZodRawShape>(def: { name: string; title: string; description: string; selfhostDescription?: string; shape: S; handler: (args: Args<S>, ctx: AgentCtx) => Promise<string | ToolOutput> } & Effects): McpTool {
  return { name: def.name, title: def.title, description: def.description, ...(def.selfhostDescription ? { selfhostDescription: def.selfhostDescription } : {}), shape: def.shape, annotations: annotations(def.title, def), handler: (args, ctx) => def.handler(args as Args<S>, ctx) };
}

export interface Estimate {
  /** The most this run should cost, in USD. */
  usd: number;
  /** The sum behind it, in words. */
  detail: string;
}

export const DEMO_NOTE = "This workspace is on demo data, so nothing is billed and the results are generated samples, not real rankings.";

const maxCostUsd = z.number().positive().max(1000).describe("The most this run may cost, in USD: the amount the user agreed to after seeing the estimate. The run is refused, and nothing is spent, if the estimate is higher.");

/** MCP tool names allow letters, digits, _ and -. Registry ids use "-"; tool names read better with "_". */
export const toolSuffix = (id: string) => id.replace(/-/g, "_");

/**
 * The two MCP tools of a paid registry tool.
 *
 * `what` finishes the sentence "Runs …"; `returns` says what comes back.
 * `estimate` must be an upper bound in normal operation. `run` is called only
 * after every guard has passed, and records its own charge with `charge()`.
 */
export function paidTools<S extends z.ZodRawShape>(def: { id: string; title: string; what: string; returns: string; shape: S; estimate: (args: Args<S>, ctx: AgentCtx) => Estimate; run: (args: Args<S>, ctx: AgentCtx, estimate: Estimate) => Promise<string> }): McpTool[] {
  const suffix = toolSuffix(def.id);
  const priced = (args: Args<S>, ctx: AgentCtx): Estimate => (ctx.demo ? { usd: 0, detail: DEMO_NOTE } : def.estimate(args, ctx));
  return [
    tool({
      name: `estimate_${suffix}`,
      title: `Estimate: ${def.title}`,
      description: `Free. What run_${suffix} would cost for this input, in USD. Call this first and tell the user the cost before running anything.`,
      shape: def.shape,
      handler: async (args, ctx) => {
        const e = priced(args, ctx);
        return `Estimated cost: ${money(e.usd)}\n${e.detail}\nTo run it, call run_${suffix} with the same input and maxCostUsd set to at least ${e.usd > 0 ? +e.usd.toFixed(4) : 0.01}.`;
      },
    }),
    tool({
      name: `run_${suffix}`,
      title: def.title,
      description: `Costs money. Runs ${def.what}. ${def.returns} Always call estimate_${suffix} first, tell the user the cost, and pass what they agreed to as maxCostUsd. Refused when the estimate is above maxCostUsd or the monthly spend cap would be passed.`,
      shape: { ...def.shape, maxCostUsd },
      // Every run is a new purchase from the provider: never safe to repeat. It only adds records.
      readOnly: false,
      destructive: false,
      idempotent: false,
      openWorld: true,
      handler: async (args, ctx) => {
        const { maxCostUsd: ceiling, ...input } = args as Args<S> & { maxCostUsd: number };
        const e = priced(input as Args<S>, ctx);
        if (e.usd > ceiling + 1e-9) throw new ToolError(`Refused: the estimate is ${money(e.usd)}, above maxCostUsd ${money(ceiling)}. Nothing was run or billed. ${e.detail}`);
        // Throws SpendCapError, with its own clear message, when the month's cap would be passed.
        if (e.usd > 0) await assertBudget(ctx.db, ctx.payer, e.usd);
        return def.run(input as Args<S>, ctx, e);
      },
    }),
  ];
}

/* ───────────── Shared input pieces ───────────── */

/** A business as find_business returns it. Agents pass the object back unchanged. */
export const businessShape = z
  .object({
    id: z.string().max(300).optional().describe("The id find_business returned. Keep it: scans of one business are grouped by it."),
    name: z.string().min(1).max(300),
    address: z.string().max(300).optional(),
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
    placeId: z.string().max(200).optional().describe("Google Place ID. The most reliable way to recognise the listing in results."),
    cid: z.string().max(40).optional(),
    rating: z.number().optional(),
    reviews: z.number().optional(),
    category: z.string().max(120).optional(),
  })
  .describe("The business, as find_business returned it. Pass the whole object back unchanged.");

export type BusinessArg = z.infer<typeof businessShape>;

/** Compact rows for the model: values joined by " · ", empty ones left out. */
export const line = (...parts: (string | number | null | undefined | false)[]) => parts.filter((p) => p !== null && p !== undefined && p !== false && p !== "").join(" · ");

/** The stored form of a business an agent passed in. Its id is what groups a business's scans and audits. */
export function toBusiness(b: BusinessArg): Business {
  return { id: b.id || b.placeId || (b.cid ? `cid:${b.cid}` : `manual:${b.lat},${b.lng}`), name: b.name, address: b.address ?? "", lat: b.lat, lng: b.lng, placeId: b.placeId, cid: b.cid, rating: b.rating, reviews: b.reviews, category: b.category };
}
