import type { Tool } from "@/core/tool";
import { activePoints, estimateCost } from "./grid";
import { createDataForSeoProvider } from "./providers/dataforseo";
import { mockProvider } from "./providers/mock-provider";
import { DEFAULT_ZOOM, POINTS_PER_REQUEST } from "./providers/provider";
import { mergeResults, newScan } from "./scan";
import type { Business, Device, GridSpec, Scan, ScanSource } from "./types";

export interface GeogridInput {
  business: Business;
  keyword: string;
  grid: GridSpec;
  depth?: number;
  source?: ScanSource;
  device?: Device;
}

/**
 * The geo-grid scan as a core Tool (for the CLI / MCP surfaces).
 * `ctx.keys.dataforseo` is "login:password"; without it the demo provider runs.
 *
 * This runs a whole scan in one call, so it suits Node (CLI, self-hosted server).
 * On Cloudflare Workers use the batched route in app/api/geogrid/rank instead:
 * a big grid needs more outgoing requests than one Worker invocation allows.
 */
export const geogridTool: Tool<GeogridInput, Scan> = {
  id: "geogrid",
  name: "Scans",
  description: "Map-pack rank across a service area",
  icon: "GridNine",
  status: "live",
  group: "workspace",

  estimateCost: (input) => estimateCost(activePoints(input.grid).length, 1, input.depth ?? 20, "live", input.source).usd,

  async run(input, ctx) {
    const [login, ...rest] = (ctx.keys.dataforseo ?? "").split(":");
    const provider = login && rest.length ? createDataForSeoProvider(login, rest.join(":")) : mockProvider;
    const depth = input.depth ?? 20;
    const id = crypto.randomUUID().replace(/-/g, "").slice(0, 10);
    let scan = newScan({ id, runId: id, business: input.business, keyword: input.keyword, grid: input.grid, depth, zoom: DEFAULT_ZOOM, provider: provider.id, source: input.source, device: input.device });
    const points = activePoints(input.grid);
    for (let i = 0; i < points.length; i += POINTS_PER_REQUEST) {
      const results = await provider.rank({ business: input.business, keyword: input.keyword, points: points.slice(i, i + POINTS_PER_REQUEST), depth, zoom: DEFAULT_ZOOM, source: scan.source, device: scan.device, at: scan.createdAt });
      scan = mergeResults(scan, results);
    }
    return { ...scan, status: scan.points.length < points.length ? "partial" : "complete" };
  },
};
