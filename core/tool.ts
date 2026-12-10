/**
 * The tool contract. Every HeatmapSEO tool (geo-grid, citations, reviews, ...)
 * lives in tools/<id>/ and exports one of these. The core turns each tool into
 * a UI page, an API route, a CLI command and an MCP tool.
 */
export type ToolStatus = "live" | "soon";

export interface ToolMeta {
  id: string;
  name: string;
  description: string;
  /** Phosphor icon name, e.g. "GridNine". */
  icon: string;
  status: ToolStatus;
  /** Which sidebar group it shows in. */
  group: "workspace" | "tools" | "growth";
}

export interface Tool<Input, Output> extends ToolMeta {
  /** Estimated provider cost in USD for this input, shown before running. */
  estimateCost(input: Input): number;
  run(input: Input, ctx: ToolContext): Promise<Output>;
}

export interface ToolContext {
  /** Provider keys the user brought (self-hosted) or we supply (hosted). */
  keys: Partial<Record<"dataforseo", string>>;
}
