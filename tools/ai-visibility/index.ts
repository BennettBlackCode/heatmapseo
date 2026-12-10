import type { Tool } from "@/core/tool";
import { estimateCost } from "./engines";
import { createDataForSeoAi } from "./providers/dataforseo";
import { mockAi } from "./providers/mock";
import { ANSWERS_PER_STEP } from "./providers/provider";
import { newRun, newRunId, normalizeInput, pendingAnswers, summarize } from "./run";
import type { AiAnswer, AiRunResult, AiVisibilityInput } from "./types";

/**
 * "Does AI recommend this business?" as a core Tool (for the CLI / MCP surfaces).
 * `ctx.keys.dataforseo` is "login:password"; without it the demo provider runs.
 *
 * This asks every prompt on every engine live and returns when all have
 * answered, which suits Node (CLI, self-hosted server, an MCP server). An MCP
 * tool should call `estimateCost` first and show it: the api engines (Claude,
 * Perplexity) cost many times what the scraper engines do. Build the report
 * from the result with `buildReport` in ./analyze.
 *
 * On Cloudflare Workers the web app runs the same steps in slices instead
 * (lib/server/ai-visibility.ts → advanceRun), because one invocation can't hold
 * forty two-minute calls open, and that path also supports the cheaper queue.
 */
export const aiVisibilityTool: Tool<AiVisibilityInput, AiRunResult> = {
  id: "ai-visibility",
  name: "AI visibility",
  description: "Do ChatGPT, Gemini and Claude recommend you?",
  icon: "Sparkle",
  status: "live",
  group: "tools",

  /** An upper bound: the scraper engines are a flat price, the api engines are priced by tokens. */
  estimateCost: (input) => estimateCost(new Set(input.prompts.map((p) => p.trim()).filter(Boolean)).size, input.engines, input.mode ?? "live").usd,

  async run(raw, ctx) {
    // The queue needs somewhere to wait between posting and collecting; a single call has nowhere, so it always asks live.
    const input = { ...normalizeInput(raw), mode: "live" as const };
    const [login, ...rest] = (ctx.keys.dataforseo ?? "").split(":");
    const provider = login && rest.length ? createDataForSeoAi(login, rest.join(":")) : mockAi;
    const run = newRun(newRunId(), input, provider.id);
    const answers = pendingAnswers(run);

    let next = 0;
    const worker = async () => {
      while (next < answers.length) {
        const a = answers[next++];
        const result = await provider.ask({ engine: a.engine, prompt: run.prompts[a.prompt], business: run.business, area: run.area, at: run.createdAt });
        const settled: AiAnswer = "data" in result ? { ...a, ...result.data, status: "done", cost: result.cost } : { ...a, status: "failed", error: result.error, cost: result.cost };
        answers[a.i] = settled;
      }
    };
    await Promise.all(Array.from({ length: Math.min(ANSWERS_PER_STEP, answers.length) }, worker));
    return { ...summarize(run, answers), answers };
  },
};
