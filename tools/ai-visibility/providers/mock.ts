/**
 * Demo provider. No network, no key: answers are written from the same
 * generated "town" of competitors the geo-grid demo uses, so the two tools
 * agree on who the competition is. The same business, prompt, engine and week
 * always give the same answer, and answers drift from week to week so re-runs
 * have something to compare.
 *
 * Each engine writes in its own shape (numbered cards, bulleted lists, prose
 * with numbered citations) and names the business in different ways ("Radiant
 * Plumbing", "Radiant Plumbing & Air LLC"), which keeps the matching honest.
 */
import { mockWorld } from "@/tools/geogrid/providers/mock";
import type { AnswerData, EngineId, Source } from "../types";
import type { AiProvider, AskRequest, AskResult } from "./provider";

function hash(str: string) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}

function rng(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WEEK = 7 * 86_400_000;
const DIRECTORIES = ["yelp.com", "angi.com", "google.com", "bbb.org", "homeadvisor.com", "thumbtack.com", "nextdoor.com", "reddit.com", "expertise.com", "consumeraffairs.com", "forbes.com", "facebook.com"];
const MODELS: Record<EngineId, string> = { chatgpt: "gpt-6", gemini: "3.5 Flash-Lite", perplexity: "sonar", claude: "claude-sonnet-5-5" };
/** How readily each engine names a typical local business. */
const LEAN: Record<EngineId, number> = { chatgpt: 0.5, gemini: 0.62, perplexity: 0.4, claude: 0.55 };
const WHY = ["fast same-day service", "upfront flat-rate pricing", "consistently strong reviews", "24/7 emergency availability", "long-standing local reputation", "licensed, insured technicians", "clear communication and fair quotes", "family-owned and operated"];

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
const siteOf = (name: string) => `${slug(name).slice(0, 28)}.com`;

/** How an engine might shorten or dress up a name. */
function variant(name: string, r: () => number) {
  const words = name.replace(/[,]/g, "").split(/\s+/);
  const roll = r();
  if (roll < 0.3 && words.length > 2) return words.slice(0, 2).join(" ");
  if (roll < 0.45) return `${name.replace(/\s*&\s*/g, " and ")}`;
  if (roll < 0.55) return `${name} LLC`;
  return name;
}

function write(req: AskRequest): AnswerData {
  const week = Math.floor((req.at ? Date.parse(req.at) : Date.now()) / WEEK);
  const r = rng(hash(`${req.business.id}|${req.prompt.trim().toLowerCase()}|${req.engine}|${week}`));
  const city = req.area.split(",")[0] || "your area";
  const trade = (req.business.category ?? "local business").toLowerCase();

  // The competition is fixed per business; how strong the business itself looks drifts slowly.
  const world = mockWorld(req.business, req.business.category ?? "services").slice(1).sort((a, b) => b.prom - a.prom).slice(0, 14);
  const strength = rng(hash(`${req.business.id}|strength`))() * 0.3 - 0.1 + Math.sin(week / 5 + hash(req.business.id)) * 0.08;
  const included = r() < LEAN[req.engine] + strength;

  const count = 3 + Math.floor(r() * 3);
  const picks: { name: string; rating: number; reviews: number; you: boolean }[] = [];
  const pool = [...world];
  while (picks.length < count && pool.length) {
    // Prominent businesses come up more often, but not always.
    const at = Math.min(pool.length - 1, Math.floor(Math.pow(r(), 1.8) * pool.length));
    const [p] = pool.splice(at, 1);
    picks.push({ name: p.name, rating: p.rating ?? 4.6, reviews: p.reviews ?? 120, you: false });
  }
  if (included) picks.splice(Math.floor(Math.pow(r(), 1.4) * picks.length), 0, { name: variant(req.business.name, r), rating: req.business.rating ?? 4.8, reviews: req.business.reviews ?? 240, you: true });

  const why = () => WHY[Math.floor(r() * WHY.length)];
  const sources: Source[] = [];
  const cite = (domain: string, title: string, path = "") => {
    const url = `https://www.${domain}/${path}`;
    if (!sources.some((s) => s.url === url)) sources.push({ url, domain, title });
    return sources.findIndex((s) => s.url === url) + 1;
  };
  const dirs = [...DIRECTORIES].sort(() => r() - 0.5).slice(0, 2 + Math.floor(r() * 3));
  for (const d of dirs) cite(d, `Best ${trade}s in ${city}`, `${slug(city)}/${slug(trade)}`);
  for (const p of picks) if (r() < (p.you ? 0.45 : 0.25)) cite(siteOf(p.you ? req.business.name : p.name), p.name);

  let markdown: string;
  if (req.engine === "chatgpt") {
    markdown = [
      `Here are the ${trade}s in **${req.area || city}** I'd start with, based on ratings, review volume and local reputation.`,
      "",
      ...picks.flatMap((p, i) => [`**${i + 1}\\. ${p.name}**`, "", `${p.rating.toFixed(1)}/5 · ${p.reviews.toLocaleString("en-US")} reviews`, "", `Known for ${why()}.`, "", "---", ""]),
      `If you tell me what you need done and which part of ${city} you're in, I can narrow it down.`,
    ].join("\n");
  } else if (req.engine === "gemini") {
    markdown = [
      `The best choice in ${city} depends on what you need, but a few well-reviewed options stand out:`,
      "",
      `### Top-Rated Options in ${city}`,
      "",
      ...picks.map((p) => `* **${p.name}:** ${p.rating.toFixed(1)} stars from about ${p.reviews.toLocaleString("en-US")} reviews, with ${why()}.`),
      "",
      "### Quick Tips Before Booking",
      "",
      "1. **Verify licensing:** check that the company is licensed and insured.",
      "2. **Get multiple quotes for major jobs:** two or three written estimates help spot overpricing.",
    ].join("\n");
  } else if (req.engine === "perplexity") {
    const [first, ...rest] = picks;
    markdown = [
      `For a strong all-around choice, **${first.name}** is one of ${city}'s most consistently well-reviewed, at about ${first.rating.toFixed(1)} stars from roughly ${first.reviews.toLocaleString("en-US")} reviews.[1] Other reputable options include ${rest.map((p) => `**${p.name}**`).join(", ")}.[1][2]`,
      "",
      ...rest.map((p) => `- **${p.name}** is noted for ${why()}.[${1 + Math.floor(r() * Math.max(1, sources.length))}]`),
      "",
      "Before hiring, check the license, ask for a written scope and price, and compare two or three bids.",
    ].join("\n");
  } else {
    markdown = [
      `There isn't one single best ${trade} in ${city}; different review sites rank them differently. These are the names that come up most often.`,
      "",
      "**Most often recommended**",
      ...picks.map((p) => `- **${p.name}**: ${p.rating.toFixed(1)} stars across ${p.reviews.toLocaleString("en-US")} reviews, with ${why()}.`),
      "",
      "**Tips for choosing**",
      "- Several of these rankings are sponsored, so read recent reviews yourself.",
      "- Get two or three quotes for larger jobs.",
    ].join("\n");
  }

  const entities = req.engine === "chatgpt" ? picks.map((p) => ({ name: p.name, domain: siteOf(p.you ? req.business.name : p.name) })) : [];
  return { markdown, sources, entities, model: MODELS[req.engine], at: new Date().toISOString() };
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** Queued demo answers "arrive" a few seconds after they're posted. */
const QUEUE_MS = 6000;
const posted = new Map<string, AskRequest>();

export const mockAi: AiProvider = {
  id: "mock",

  async ask(req): Promise<AskResult> {
    await wait(350 + (hash(req.prompt + req.engine) % 500));
    return { data: write(req) };
  },

  async post(_engine, tasks) {
    return tasks.map((t) => {
      const taskId = `mock-${Date.now()}-${t.tag}`;
      posted.set(taskId, t);
      return { tag: t.tag, taskId };
    });
  },

  async collect(_engine, taskId) {
    const req = posted.get(taskId);
    // A restarted server forgets the queue. Real queues don't; say so rather than wait forever.
    if (!req) return { error: "The demo queue was reset" };
    if (Date.now() - Number(taskId.split("-")[1]) < QUEUE_MS) return { pending: true };
    posted.delete(taskId);
    return { data: write(req) };
  },
};
