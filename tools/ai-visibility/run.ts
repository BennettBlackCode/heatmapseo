import { buildReport } from "./analyze";
import { ENGINES, estimateCost, isEngine } from "./engines";
import { cleanDomain } from "./match";
import { areaOf } from "./prompts";
import { MAX_PROMPT_LENGTH, MAX_PROMPTS, type AiAnswer, type AiProviderId, type AiRun, type AiVisibilityInput, type EngineId } from "./types";

/** Tidy what a caller sent. Throws a readable message when it can't be run. */
export function normalizeInput(input: Partial<AiVisibilityInput>): Required<AiVisibilityInput> {
  const business = input.business;
  if (!business || typeof business.id !== "string" || typeof business.name !== "string" || !business.name.trim()) throw new Error("Pick a business");
  const prompts = [...new Set((Array.isArray(input.prompts) ? input.prompts : []).map((p) => (typeof p === "string" ? p.replace(/\s+/g, " ").trim() : "")).filter(Boolean))];
  if (!prompts.length) throw new Error("Add at least one prompt");
  if (prompts.length > MAX_PROMPTS) throw new Error(`Use ${MAX_PROMPTS} prompts or fewer`);
  if (prompts.some((p) => p.length > MAX_PROMPT_LENGTH)) throw new Error(`Keep each prompt under ${MAX_PROMPT_LENGTH} characters`);
  // Keep the catalog's order whatever order they arrived in.
  const asked = Array.isArray(input.engines) ? input.engines : [];
  const engines = (Object.keys(ENGINES) as EngineId[]).filter((e) => asked.some((x) => isEngine(x) && x === e));
  if (!engines.length) throw new Error("Pick at least one engine");
  return {
    business: { ...business, address: typeof business.address === "string" ? business.address : "", lat: Number(business.lat) || 0, lng: Number(business.lng) || 0 },
    domain: cleanDomain(input.domain) || null,
    prompts,
    engines,
    mode: input.mode === "queued" ? "queued" : "live",
  };
}

export const newRunId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 12);

export function newRun(id: string, input: Required<AiVisibilityInput>, provider: AiProviderId, createdAt = new Date().toISOString()): AiRun {
  return {
    id,
    createdAt,
    business: input.business,
    domain: input.domain ?? null,
    area: areaOf(input.business.address),
    prompts: input.prompts,
    engines: input.engines,
    mode: input.mode,
    provider,
    status: "running",
    total: input.prompts.length * input.engines.length,
    done: 0,
    estimate: provider === "mock" ? 0 : estimateCost(input.prompts.length, input.engines, input.mode).usd,
    cost: 0,
    metrics: null,
  };
}

/** Every prompt × engine cell, waiting to be asked. */
export function pendingAnswers(run: Pick<AiRun, "prompts" | "engines">): AiAnswer[] {
  return run.prompts.flatMap((_, prompt) => run.engines.map((engine, e): AiAnswer => ({ i: prompt * run.engines.length + e, prompt, engine, status: "pending" })));
}

const settled = (a: AiAnswer) => a.status === "done" || a.status === "failed";

/** Fold the answers so far into the run's stored summary. Complete once nothing is outstanding. */
export function summarize(run: AiRun, answers: AiAnswer[]): AiRun {
  const done = answers.filter(settled).length;
  const cost = run.provider === "mock" ? 0 : +answers.reduce((sum, a) => sum + (a.cost ?? 0), 0).toFixed(6);
  const finished = done >= run.total;
  return {
    ...run,
    done,
    cost,
    metrics: buildReport(run, answers).metrics,
    status: !finished ? "running" : answers.some((a) => a.status === "failed") ? "partial" : "complete",
  };
}
