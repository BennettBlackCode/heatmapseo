import type { EngineId, RunMode } from "./types";

/**
 * The AI engines a check can ask, all through DataForSEO's AI Optimization API.
 *
 *   scraper  LLM Scraper: the answer the real ChatGPT / Gemini app gives a
 *            signed-out user, with its sources. Flat price per answer.
 *            Live $0.004 (measured 2026-11-30), standard queue $0.0012.
 *   api      LLM Responses: the model's API with web search on. DataForSEO adds
 *            $0.0006 to whatever the model's maker charges for the tokens, so
 *            the price moves with the answer. No scraper exists for these two.
 *            Measured 2026-11-30 at 1,024 output tokens: Perplexity `sonar`
 *            $0.0058, Claude Sonnet with web search $0.048.
 *
 * `live` for the api engines is a ceiling used for the "up to" estimate, not a
 * fixed price. The real charge is recorded from each response.
 */
export interface EngineSpec {
  id: EngineId;
  label: string;
  kind: "scraper" | "api";
  /** Path segment in /v3/ai_optimization/<slug>/… */
  slug: string;
  /** USD per live answer. */
  live: number;
  /** USD per queued answer, where the engine has a queue. */
  queued?: number;
  /** On when a new check opens. The api engines cost 4–25× more, so they are opt-in. */
  byDefault: boolean;
}

export const ENGINES: Record<EngineId, EngineSpec> = {
  chatgpt: { id: "chatgpt", label: "ChatGPT", kind: "scraper", slug: "chat_gpt", live: 0.004, queued: 0.0012, byDefault: true },
  gemini: { id: "gemini", label: "Gemini", kind: "scraper", slug: "gemini", live: 0.004, queued: 0.0012, byDefault: true },
  perplexity: { id: "perplexity", label: "Perplexity", kind: "api", slug: "perplexity", live: 0.015, byDefault: false },
  claude: { id: "claude", label: "Claude", kind: "api", slug: "claude", live: 0.1, byDefault: false },
};

export const ENGINE_IDS = Object.keys(ENGINES) as EngineId[];
export const DEFAULT_ENGINES = ENGINE_IDS.filter((e) => ENGINES[e].byDefault);
export const isEngine = (v: unknown): v is EngineId => typeof v === "string" && v in ENGINES;

/** Only the scraper engines have a queue; the api engines always answer live. */
export const usesQueue = (engine: EngineId, mode: RunMode) => mode === "queued" && ENGINES[engine].queued !== undefined;

export const answerCost = (engine: EngineId, mode: RunMode) => (usesQueue(engine, mode) ? ENGINES[engine].queued! : ENGINES[engine].live);

export interface CostEstimate {
  /** The most the run should cost, USD. */
  usd: number;
  answers: number;
  lines: { engine: EngineId; each: number; usd: number }[];
}

export function estimateCost(prompts: number, engines: EngineId[], mode: RunMode = "live"): CostEstimate {
  const lines = engines.map((engine) => {
    const each = answerCost(engine, mode);
    return { engine, each, usd: each * prompts };
  });
  return { usd: +lines.reduce((a, l) => a + l.usd, 0).toFixed(4), answers: prompts * engines.length, lines };
}
