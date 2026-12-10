import type { Business } from "@/tools/geogrid/types";

export type EngineId = "chatgpt" | "gemini" | "perplexity" | "claude";
/** "live" answers come back within the request; "queued" posts tasks and collects them minutes later, for less. */
export type RunMode = "live" | "queued";
export type AiProviderId = "mock" | "dataforseo";

/** What a check is asked to do. This is the tool's input (core/tool.ts). */
export interface AiVisibilityInput {
  business: Business;
  /** The business's website, used to spot it in answers and cited sources. */
  domain?: string | null;
  /** Up to MAX_PROMPTS questions a customer might ask. */
  prompts: string[];
  engines: EngineId[];
  mode?: RunMode;
}

export interface Source {
  url: string;
  domain: string;
  title?: string;
}

export interface Entity {
  name: string;
  /** The business's site, when the engine links one. */
  domain?: string;
}

/** One engine's answer to one prompt, as the provider returned it. */
export interface AnswerData {
  /** The answer as markdown. */
  markdown: string;
  sources: Source[];
  /** Businesses the engine itself tagged in the answer (ChatGPT's brand entities and business cards). */
  entities: Entity[];
  /** The model the engine says it used. */
  model?: string;
  at?: string;
}

export type AnswerStatus = "pending" | "running" | "queued" | "done" | "failed";

/** One prompt × engine cell of a run. */
export interface AiAnswer extends Partial<AnswerData> {
  /** Position in the run: promptIndex * engines.length + engineIndex. */
  i: number;
  prompt: number;
  engine: EngineId;
  status: AnswerStatus;
  error?: string;
  /** USD DataForSEO reported for this answer. */
  cost?: number;
}

/** The headline numbers, stored with the run so lists never load answers. */
export interface RunMetrics {
  answered: number;
  mentioned: number;
  failed: number;
  /** mentioned ÷ answered, 0–1. Null until something has answered. */
  score: number | null;
  avgPosition: number | null;
  byEngine: { engine: EngineId; answered: number; mentioned: number }[];
}

export interface AiRun {
  id: string;
  createdAt: string;
  business: Business;
  domain: string | null;
  /** "Austin, TX": where the prompts are about. */
  area: string;
  prompts: string[];
  engines: EngineId[];
  mode: RunMode;
  provider: AiProviderId;
  status: "running" | "complete" | "partial";
  total: number;
  /** Answers that have come back (done or failed). */
  done: number;
  /** Shown before the run: the most it should cost. */
  estimate: number;
  /** USD DataForSEO reported, summed over answers. */
  cost: number;
  metrics: RunMetrics | null;
}

/** What the tool returns: the run with every answer. */
export interface AiRunResult extends AiRun {
  answers: AiAnswer[];
}

export const MAX_PROMPTS = 10;
export const MAX_PROMPT_LENGTH = 300;
