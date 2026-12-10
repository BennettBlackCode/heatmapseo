import type { ToolMeta } from "@/core/tool";

/** Every tool registers here. Adding a tool = a folder in tools/ + one line below. */
export const tools: ToolMeta[] = [
  { id: "geogrid", name: "Scans", description: "Map-pack rank across a service area", icon: "GridNine", status: "live", group: "workspace" },
  { id: "citations", name: "Citations", description: "Find missing and inconsistent listings", icon: "ListChecks", status: "live", group: "tools" },
  { id: "reviews", name: "Reviews", description: "Review velocity against competitors", icon: "Star", status: "live", group: "tools" },
  { id: "gbp-audit", name: "GBP audit", description: "Score a Business Profile against competitors", icon: "IdentificationCard", status: "live", group: "tools" },
  { id: "ai-visibility", name: "AI visibility", description: "Do ChatGPT, Gemini and Claude recommend you?", icon: "Sparkle", status: "live", group: "tools" },
  { id: "prospects", name: "Prospects", description: "A shareable sales report for a business that isn't a client yet", icon: "Crosshair", status: "live", group: "growth" },
];
