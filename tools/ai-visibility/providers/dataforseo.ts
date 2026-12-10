/**
 * DataForSEO AI Optimization adapter. One key, four engines.
 *
 * Portions adapted from OpenSEO (https://github.com/every-app/open-seo),
 * Copyright (c) 2026 Ben Senescu, MIT. See THIRD_PARTY_NOTICES.md. Taken from
 * its ai-tracking.ts / ai.ts / llm-models.ts: the keyword escaping, the
 * task_post → task_get flow and its in-progress codes, joining LLM Responses
 * sections, and picking the model from the live catalog.
 *
 * Endpoints (all checked against the live API on 2026-11-30):
 *
 *   LLM Scraper, ChatGPT and Gemini: the consumer app's answer.
 *     POST /v3/ai_optimization/{chat_gpt|gemini}/llm_scraper/live/advanced      $0.004, ~15 s (up to 120 s)
 *     POST /v3/ai_optimization/{chat_gpt|gemini}/llm_scraper/task_post          $0.0012 standard (≤45 min), ≤100 tasks per call
 *     GET  /v3/ai_optimization/{chat_gpt|gemini}/llm_scraper/task_get/advanced/{id}   free
 *     result[0]: markdown, sources[{url, domain, title}], model; ChatGPT adds
 *     brand_entities[{title}] and chat_gpt_local_businesses items.
 *
 *   LLM Responses, Perplexity and Claude: the model API with web search.
 *     POST /v3/ai_optimization/{perplexity|claude}/llm_responses/live           $0.0006 + the model's own bill
 *     GET  /v3/ai_optimization/{slug}/llm_responses/models                      free
 *     result[0]: items[{type: "message", sections[{text, annotations[{title, url}]}]}], model_name, money_spent.
 *
 * Every task carries `cost`, the USD DataForSEO charged; that is what gets recorded.
 * A Live call takes exactly one task. Nothing here retries: a retried call is a second bill.
 */
import type { Business } from "@/tools/geogrid/types";
import { ENGINES } from "../engines";
import { cleanDomain } from "../match";
import { countryOf } from "../prompts";
import type { AnswerData, Entity, Source } from "../types";
import type { AiProvider, AskRequest, AskResult } from "./provider";

const API = "https://api.dataforseo.com/v3";
/** Live answers are documented at up to 120 s. */
const LIVE_TIMEOUT_MS = 150_000;
const SHORT_TIMEOUT_MS = 30_000;
/** Answer length cap for the api engines. Their bill grows with tokens, so this is also a spend cap. */
const MAX_OUTPUT_TOKENS = 1024;
/** Task Created / Task Handed / Task In Queue: not done yet. */
const IN_PROGRESS = new Set([20100, 40601, 40602]);
const LOCATION_CODE = { US: 2840, CA: 2124, GB: 2826, AU: 2036 } as const;

interface DfsTask {
  id?: string;
  status_code?: number;
  status_message?: string;
  cost?: number;
  data?: { tag?: string };
  result?: unknown[] | null;
}
interface DfsResponse {
  status_code?: number;
  status_message?: string;
  tasks?: DfsTask[];
}

interface ScraperResult {
  markdown?: string | null;
  model?: string | null;
  datetime?: string | null;
  sources?: { url?: string | null; title?: string | null }[] | null;
  brand_entities?: { title?: string | null; urls?: { domain?: string | null }[] | null }[] | null;
  items?: { type?: string; items?: { title?: string | null; domain?: string | null }[] | null }[] | null;
}
interface ResponsesResult {
  model_name?: string | null;
  datetime?: string | null;
  items?: { type?: string; sections?: { text?: string | null; annotations?: { title?: string | null; url?: string | null }[] | null }[] | null }[] | null;
}

/** "2026-12-01 07:10:00 +00:00" → ISO. */
const isoOf = (s?: string | null) => {
  const d = s ? new Date(s.replace(" ", "T").replace(" ", "")) : null;
  return d && !Number.isNaN(d.valueOf()) ? d.toISOString() : undefined;
};

/** De-duplicated cited pages, minus tracking parameters and text-fragment anchors. */
export function cleanSources(list: { url?: string | null; title?: string | null }[]): Source[] {
  const seen = new Map<string, Source>();
  for (const item of list) {
    let url: URL;
    try {
      url = new URL(item.url ?? "");
    } catch {
      continue;
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") continue;
    url.hash = "";
    for (const key of [...url.searchParams.keys()]) if (/^utm_/i.test(key) || ["gclid", "fbclid", "msclkid"].includes(key.toLowerCase())) url.searchParams.delete(key);
    const href = url.toString();
    const title = item.title?.trim() || undefined;
    const known = seen.get(href);
    if (known) known.title ??= title;
    else seen.set(href, { url: href, domain: cleanDomain(url.hostname) || url.hostname, title });
  }
  return [...seen.values()];
}

export function parseScraper(raw: unknown): AnswerData | null {
  const r = raw as ScraperResult | null;
  const markdown = r?.markdown?.replaceAll("\0", "").trim();
  if (!r || !markdown) return null;
  const entities: Entity[] = [];
  const add = (name?: string | null, domain?: string | null) => {
    const n = name?.trim();
    if (n && !entities.some((e) => e.name === n)) entities.push({ name: n, ...(domain ? { domain: cleanDomain(domain) || undefined } : {}) });
  };
  // The business cards carry each business's own site, so they go first.
  for (const item of r.items ?? []) if (item.type === "chat_gpt_local_businesses") for (const b of item.items ?? []) add(b.title, b.domain);
  for (const b of r.brand_entities ?? []) add(b.title, b.urls?.[0]?.domain);
  return { markdown, sources: cleanSources(r.sources ?? []), entities, model: r.model ?? undefined, at: isoOf(r.datetime) };
}

export function parseResponses(raw: unknown): AnswerData | null {
  const r = raw as ResponsesResult | null;
  // A message is a run of text fragments, each with the pages it cites: joined with nothing between them they read as written.
  const messages = (r?.items ?? []).filter((i) => i.type === "message").map((i) => ({ text: (i.sections ?? []).map((s) => s.text ?? "").join(""), sections: i.sections ?? [] }));
  // Claude narrates before it searches ("I'll search for…"). Keep the answer, not the narration.
  const longest = Math.max(0, ...messages.map((m) => m.text.length));
  const kept = messages.filter((m) => m.text.length >= 200 || m.text.length === longest);
  const markdown = kept.map((m) => m.text).join("\n\n").replaceAll("\0", "").trim();
  if (!r || !markdown) return null;
  return { markdown, sources: cleanSources(kept.flatMap((m) => m.sections.flatMap((s) => s.annotations ?? []))), entities: [], model: r.model_name ?? undefined, at: isoOf(r.datetime) };
}

/** DataForSEO decodes %-escapes in a keyword and turns "+" into a space. */
const escapeKeyword = (prompt: string) => prompt.replace(/%/g, "%25").replace(/\+/g, "%2B");
const coord = (n: number) => +n.toFixed(6);
const hasCoords = (b: Business) => Number.isFinite(b.lat) && Number.isFinite(b.lng) && (b.lat !== 0 || b.lng !== 0);

function scraperTask(req: AskRequest, tag?: string) {
  const country = countryOf(req.business.address);
  return {
    keyword: escapeKeyword(req.prompt),
    language_code: "en",
    // Gemini can be asked from a point on the map, like someone standing in the service area. ChatGPT only takes a country.
    ...(req.engine === "gemini" && hasCoords(req.business) ? { location_coordinate: `${coord(req.business.lat)},${coord(req.business.lng)},20000` } : { location_code: LOCATION_CODE[country] }),
    ...(tag ? { tag } : {}),
  };
}

/** Highest-numbered Sonnet in the catalog: Claude's everyday model, and a fraction of Opus's price. */
export function pickClaudeModel(names: string[]): string | null {
  let best: { name: string; version: number[] } | null = null;
  for (const name of names) {
    const m = /^claude-sonnet-(\d+(?:-\d+)*)$/.exec(name);
    if (!m) continue;
    const version = m[1].split("-").map(Number);
    // A trailing date ("…-20251001") is a pinned release of an alias already listed.
    if (version.some((v) => v > 1000)) continue;
    if (!best || compareVersions(version, best.version) > 0) best = { name, version };
  }
  return best?.name ?? null;
}

function compareVersions(a: number[], b: number[]) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

const CATALOG_TTL_MS = 60 * 60 * 1000;
const catalog = new Map<string, { names: string[]; at: number }>();

export function createDataForSeoAi(login: string, password: string): AiProvider {
  const auth = `Basic ${btoa(`${login}:${password}`)}`;

  async function call(method: "GET" | "POST", path: string, body: unknown, timeout: number): Promise<DfsResponse> {
    const res = await fetch(`${API}${path}`, {
      method,
      headers: { Authorization: auth, "Content-Type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(timeout),
    });
    if (res.status === 401) throw new Error("DataForSEO rejected the login. Check DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD.");
    if (res.status === 402) throw new Error("The DataForSEO balance is too low for this.");
    if (!res.ok) throw new Error(`DataForSEO HTTP ${res.status}`);
    const json = (await res.json()) as DfsResponse;
    if (json.status_code !== 20000) throw new Error(json.status_message || `DataForSEO status ${json.status_code}`);
    return json;
  }

  const message = (e: unknown) => (e instanceof Error ? (e.name === "TimeoutError" ? "No answer in time" : e.message) : "Request failed");

  /** The model names DataForSEO accepts. An unknown `model_name` fails as a billed task, so it is checked first. Free. */
  async function models(slug: string): Promise<string[]> {
    const hit = catalog.get(slug);
    if (hit && Date.now() - hit.at < CATALOG_TTL_MS) return hit.names;
    const json = await call("GET", `/ai_optimization/${slug}/llm_responses/models`, undefined, SHORT_TIMEOUT_MS);
    const names = ((json.tasks?.[0]?.result ?? []) as { model_name?: string }[]).map((r) => r.model_name).filter((n): n is string => typeof n === "string");
    if (names.length) catalog.set(slug, { names, at: Date.now() });
    return names;
  }

  async function responsesBody(req: AskRequest): Promise<Record<string, unknown>> {
    const country = countryOf(req.business.address);
    const names = await models(ENGINES[req.engine].slug);
    if (req.engine === "perplexity") {
      const model = names.includes("sonar") ? "sonar" : names[names.length - 1];
      if (!model) throw new Error("DataForSEO lists no Perplexity model right now");
      // Sonar always searches the web; there is no switch for it.
      return { user_prompt: req.prompt, model_name: model, max_output_tokens: MAX_OUTPUT_TOKENS, web_search_country_iso_code: country };
    }
    const model = pickClaudeModel(names);
    if (!model) throw new Error("DataForSEO lists no Claude Sonnet model right now");
    return {
      user_prompt: req.prompt,
      model_name: model,
      max_output_tokens: MAX_OUTPUT_TOKENS,
      // `web_search` only permits a search; `force_web_search` makes it happen, which is what gives the answer sources.
      web_search: true,
      force_web_search: true,
      web_search_country_iso_code: country,
      ...(req.area ? { web_search_city: req.area.split(",")[0] } : {}),
    };
  }

  function outcome(task: DfsTask | undefined, parse: (raw: unknown) => AnswerData | null): AskResult {
    const cost = typeof task?.cost === "number" ? task.cost : undefined;
    if (!task) return { error: "DataForSEO returned no task" };
    if (task.status_code !== 20000) return { error: task.status_message || `DataForSEO task status ${task.status_code}`, cost };
    const data = parse(task.result?.[0] ?? null);
    return data ? { data, cost } : { error: "The engine gave no answer", cost };
  }

  return {
    id: "dataforseo",

    async ask(req) {
      const spec = ENGINES[req.engine];
      try {
        if (spec.kind === "scraper") {
          const json = await call("POST", `/ai_optimization/${spec.slug}/llm_scraper/live/advanced`, [scraperTask(req)], LIVE_TIMEOUT_MS);
          return outcome(json.tasks?.[0], parseScraper);
        }
        const json = await call("POST", `/ai_optimization/${spec.slug}/llm_responses/live`, [await responsesBody(req)], LIVE_TIMEOUT_MS);
        return outcome(json.tasks?.[0], parseResponses);
      } catch (e) {
        return { error: message(e) };
      }
    },

    async post(engine, tasks) {
      const spec = ENGINES[engine];
      if (spec.kind !== "scraper") return tasks.map((t) => ({ tag: t.tag, error: `${spec.label} has no queue` }));
      try {
        const json = await call("POST", `/ai_optimization/${spec.slug}/llm_scraper/task_post`, tasks.map((t) => scraperTask(t, t.tag)), SHORT_TIMEOUT_MS);
        const byTag = new Map((json.tasks ?? []).map((t) => [t.data?.tag, t]));
        return tasks.map((t) => {
          const posted = byTag.get(t.tag);
          const cost = typeof posted?.cost === "number" ? posted.cost : undefined;
          if (!posted?.id || posted.status_code !== 20100) return { tag: t.tag, cost, error: posted?.status_message || "DataForSEO didn't accept the task" };
          return { tag: t.tag, taskId: posted.id, cost };
        });
      } catch (e) {
        return tasks.map((t) => ({ tag: t.tag, error: message(e) }));
      }
    },

    async collect(engine, taskId) {
      const spec = ENGINES[engine];
      try {
        const json = await call("GET", `/ai_optimization/${spec.slug}/llm_scraper/task_get/advanced/${encodeURIComponent(taskId)}`, undefined, SHORT_TIMEOUT_MS);
        const task = json.tasks?.[0];
        if (task?.status_code !== undefined && IN_PROGRESS.has(task.status_code)) return { pending: true };
        // The task was billed when it was posted; task_get itself is free.
        const result = outcome(task, parseScraper);
        return "data" in result ? { data: result.data } : { error: result.error };
      } catch {
        // A failed fetch of a finished task loses nothing: ask again later.
        return { pending: true };
      }
    },
  };
}
