import type { Business } from "@/tools/geogrid/types";
import type { AiProviderId, AnswerData, EngineId } from "../types";

export interface AskRequest {
  engine: EngineId;
  prompt: string;
  business: Business;
  /** "Austin, TX" */
  area: string;
  /** ISO time of the run. Only the demo provider uses it (so history drifts). */
  at?: string;
}

/**
 * One answer, or why there isn't one. A provider never throws for a failed
 * answer: a failed call can still be billed, and the caller records `cost`
 * either way.
 */
export type AskResult = { data: AnswerData; cost?: number } | { error: string; cost?: number };

export interface PostedTask {
  /** The caller's own id for the answer, echoed back. */
  tag: string;
  taskId?: string;
  cost?: number;
  error?: string;
}

/**
 * Where AI answers come from. Every call here is paid (on the real provider),
 * so nothing in this interface retries on its own.
 */
export interface AiProvider {
  id: AiProviderId;
  /** Ask now and wait for the answer (up to ~2 minutes). */
  ask(req: AskRequest): Promise<AskResult>;
  /** Queue answers for one engine. Billed here; the answers are collected later for free. */
  post(engine: EngineId, tasks: (AskRequest & { tag: string })[]): Promise<PostedTask[]>;
  /** Fetch a queued answer. `pending` means ask again later. */
  collect(engine: EngineId, taskId: string): Promise<{ pending: true } | AskResult>;
}

/** Live answers asked at once. A Worker holds 6 connections open; stay under. */
export const ANSWERS_PER_STEP = 5;
