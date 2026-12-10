/**
 * A citation check, one slice at a time.
 *
 * A check is about 30 Google searches plus a page read per listing found:
 * more outgoing requests than one Worker invocation may make (50 on the free
 * plan), and the searches sit in DataForSEO's queue for a couple of minutes.
 * So the run is a plain object and `step` moves it forward a bounded amount:
 *
 *   1. post     every search, in one queue call
 *   2. collect  finished searches, up to COLLECT_PER_STEP a step (free polls)
 *   3. verify   read up to PAGES_PER_STEP listing pages a step, compare NAP+W
 *
 * Each step makes at most ~30 outgoing requests. The caller saves the run
 * after every step (lib/server/citations.ts holds it in D1, under a lease so
 * two tabs never pay for the same step).
 */
import type { ProviderId } from "@/tools/geogrid/types";
import { OPEN_DEPTH, estimateUsd } from "./cost";
import { DIRECTORY, directoriesFor, directoryOfHost, hostIn } from "./directories";
import { cityOf, compareListing, otherPlace, domainOf, findPhones, fmtPhone, MATCH_MIN, nameScore, normText, phoneDigits, pickListing, placeWords, readPage, resultScore, sameSite, type PageCapture } from "./match";
import type { CitationProvider, SearchItem } from "./providers/provider";
import { buildReport } from "./report";
import type { CitationInput, CitationRun, CostLine, Field, FieldCheck, Listing, Nap, OtherListing, SearchTask } from "./types";

export const COLLECT_PER_STEP = 15;
export const PAGES_PER_STEP = 12;
/** Standard-queue searches take a couple of minutes; asking sooner only wastes requests. */
const FIRST_POLL_MS = 45_000;
const POLL_MS = 12_000;
/** A search still queued after this is given up on. */
const SEARCH_DEADLINE_MS = 45 * 60_000;
const MAX_OTHERS = 15;
/** Sites that mention every business and are never a citation. */
const NOT_CITATIONS = /(^|\.)(google\.[a-z.]+|youtube\.com|wikipedia\.org|reddit\.com|instagram\.com|x\.com|twitter\.com|linkedin\.com|tiktok\.com|pinterest\.com|usphonebook\.com|truepeoplesearch\.com|fastpeoplesearch\.com|whitepages\.com|spokeo\.com|npidb\.org)$/;

export const newRunId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 12);

const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** Tidy what a caller sent. Throws a readable message when it can't be run. */
export function normalizeInput(input: Partial<CitationInput>): Required<CitationInput> {
  const b = input.business;
  if (!b || typeof b.id !== "string" || typeof b.name !== "string" || !b.name.trim()) throw new Error("Pick a business");
  const nap: Nap = { name: text(input.nap?.name, 200) || b.name.trim(), address: text(input.nap?.address, 300) || text(b.address, 300), phone: text(input.nap?.phone, 40), website: text(input.nap?.website, 300) };
  if (nap.phone && !phoneDigits(nap.phone)) throw new Error("The phone number should be a 10-digit US number");
  return {
    business: { ...b, name: b.name.trim(), address: text(b.address, 300), lat: Number(b.lat) || 0, lng: Number(b.lng) || 0 },
    nap: { ...nap, phone: nap.phone ? fmtPhone(phoneDigits(nap.phone)) : "", website: domainOf(nap.website) || nap.website },
    tier: input.tier === "core" ? "core" : "all",
  };
}

/** The name to search for: the part before a comma or dash ("Radiant Plumbing, Air Conditioning, & Electrical" → "Radiant Plumbing"). */
export function searchName(name: string) {
  const head = name.split(/\s*[,|(]\s*|\s+[-–—]\s+/)[0].trim();
  return (head.split(/\s+/).length >= 2 ? head : name).replace(/"/g, "").trim();
}

/** The searches a check makes: one `site:` search per directory, then the name on its own. */
export function searchesFor(nap: Nap, dirs: string[]): SearchTask[] {
  const name = searchName(nap.name);
  const city = cityOf(nap.address);
  const tasks: SearchTask[] = dirs.map((id) => ({ tag: `dir:${id}`, keyword: `site:${DIRECTORY[id].domain} "${name}"${city ? ` ${city}` : ""}`, state: "todo" }));
  // A phone search was tried and dropped: Google ignores the quotes on a number and returns people-search pages.
  tasks.push({ tag: "name", keyword: `"${name}"${city ? ` ${city}` : ""}`, state: "todo" });
  return tasks;
}

export function newRun(id: string, input: Required<CitationInput>, provider: ProviderId, createdAt = new Date().toISOString()): CitationRun {
  const dirs = directoriesFor(input.business.category, input.tier);
  const listings: Listing[] = dirs.map((d) => ({ dir: d.id, status: d.check === "none" ? "unchecked" : "pending" }));
  return {
    id,
    createdAt,
    provider,
    business: input.business,
    nap: input.nap,
    tier: input.tier,
    status: "running",
    phase: "search",
    listings,
    others: [],
    searches: searchesFor(
      input.nap,
      dirs.filter((d) => d.check === "search").map((d) => d.id),
    ),
    estimate: provider === "mock" ? 0 : estimateUsd({ category: input.business.category, tier: input.tier }),
    cost: 0,
    costLines: [],
    notes: [],
    score: 0,
  };
}

function bill(run: CitationRun, label: string, calls: number, usd: number) {
  if (!calls) return;
  const lines = [...run.costLines];
  const at = lines.findIndex((l) => l.label === label);
  const line: CostLine = at >= 0 ? { ...lines[at] } : { label, calls: 0, usd: 0 };
  line.calls += calls;
  line.usd = +(line.usd + usd).toFixed(6);
  if (at >= 0) lines[at] = line;
  else lines.push(line);
  run.costLines = lines;
  run.cost = +lines.reduce((s, l) => s + l.usd, 0).toFixed(6);
}

/** Raw results of the name search, held until every search is in. Not part of the stored run. */
type Held = SearchTask & { items?: SearchItem[] };

function settleDirectory(run: CitationRun, dir: string, items: SearchItem[]) {
  const l = run.listings.find((x) => x.dir === dir);
  const d = DIRECTORY[dir];
  if (!l || !d) return;
  const best = pickListing(
    items.filter((it) => hostIn(it.host, d)),
    run.nap,
  );
  if (best) Object.assign(l, { status: "found", url: best.item.url, title: best.item.title, snippet: best.item.snippet, match: best.score, page: "pending" } satisfies Partial<Listing>);
  else l.status = d.absent === "unknown" ? "unchecked" : "missing";
}

/**
 * Once every search is in: listings the name search turned up on
 * directories whose own search missed them, and the other sites that mention
 * the business.
 */
function settleOpenSearches(run: CitationRun) {
  const items = (run.searches as Held[]).flatMap((s) => (s.tag === "name" || s.tag === "phone" ? (s.items ?? []) : []));
  const own = domainOf(run.nap.website);
  const phone = phoneDigits(run.nap.phone);
  const place = placeWords(run.nap.address);
  const others: OtherListing[] = [];
  for (const it of items) {
    const dir = directoryOfHost(it.host);
    if (dir) {
      const l = run.listings.find((x) => x.dir === dir.id);
      if (l && l.status === "missing" && resultScore(it, run.nap) >= MATCH_MIN) Object.assign(l, { status: "found", url: it.url, title: it.title, snippet: it.snippet, match: resultScore(it, run.nap), page: "pending" } satisfies Partial<Listing>);
      continue;
    }
    if (!it.host || NOT_CITATIONS.test(it.host) || (own && sameSite(it.host, own)) || others.some((o) => o.domain === it.host)) continue;
    const phones = findPhones(`${it.title} ${it.snippet}`);
    const named = nameScore(run.nap.name, it.title, place) >= 0.5 || nameScore(run.nap.name, it.snippet, place) >= 0.5;
    const phoneHit = !!phone && phones.includes(phone);
    if (!named && !phoneHit) continue;
    others.push({ url: it.url, domain: it.host, title: it.title, snippet: it.snippet.slice(0, 300), phone: !phones.length ? null : phoneHit ? "ok" : "wrong", ...(phones.length && !phoneHit ? { phoneSeen: fmtPhone(phones[0]) } : {}) });
    if (others.length >= MAX_OTHERS) break;
  }
  run.others = others;
  for (const s of run.searches as Held[]) delete s.items;
}

/** Is a read page about this business? A login wall or a "not found" page isn't. */
function pageIsAbout(cap: PageCapture, nap: Nap) {
  const body = normText(`${cap.title ?? ""} ${cap.t ?? ""}`);
  const phone = phoneDigits(nap.phone);
  if (phone && findPhones(cap.t).includes(phone)) return true;
  const words = normText(nap.name)
    .split(" ")
    .filter((w) => w.length > 3);
  return words.length > 0 && words.filter((w) => body.includes(w)).length >= Math.min(2, words.length);
}

export interface Step {
  run: CitationRun;
  /** USD billed in this step. */
  billed: number;
  /** How long to wait before the next step. 0 = more to do now. */
  waitMs: number;
}

/** Move a run forward one bounded slice. Never throws for one bad search or page; a failed queue post fails the run. */
export async function step(input: CitationRun, provider: CitationProvider, now = Date.now()): Promise<Step> {
  const run: CitationRun = structuredClone(input);
  const before = run.cost;
  const done = (waitMs: number): Step => {
    const report = buildReport(run);
    run.score = report.score;
    return { run, billed: +(run.cost - before).toFixed(6), waitMs };
  };
  if (run.status !== "running") return done(0);
  const mock = provider.id === "mock";

  // 1 · Post every search in one call.
  const todo = run.searches.filter((s) => s.state === "todo");
  if (todo.length) {
    try {
      const posted = await provider.post(
        todo.map((s) => ({ tag: s.tag, keyword: s.keyword, depth: s.tag.startsWith("dir:") ? 10 : OPEN_DEPTH })),
        run.nap,
      );
      const iso = new Date(now).toISOString();
      let site = 0;
      let open = 0;
      for (const p of posted) {
        const s = run.searches.find((x) => x.tag === p.tag);
        if (!s) continue;
        if (s.tag.startsWith("dir:")) site += p.cost;
        else open += p.cost;
        if (p.taskId) Object.assign(s, { state: "queued", taskId: p.taskId, postedAt: iso });
        else {
          s.state = "failed";
          if (s.tag.startsWith("dir:")) settleFailed(run, s.tag.slice(4));
        }
      }
      bill(run, "Directory searches", posted.filter((p) => p.tag.startsWith("dir:") && p.taskId).length, site);
      bill(run, "Name search", posted.filter((p) => !p.tag.startsWith("dir:") && p.taskId).length, open);
    } catch (e) {
      run.status = "failed";
      run.phase = "done";
      run.notes = [...run.notes, `The searches couldn't be queued: ${e instanceof Error ? e.message : "request failed"}.`];
      return done(0);
    }
    return done(mock ? 1500 : FIRST_POLL_MS);
  }

  // 2 · Collect finished searches.
  const queued = run.searches.filter((s) => s.state === "queued" && s.taskId);
  if (queued.length) {
    const ripe = queued.filter((s) => mock || now - Date.parse(s.postedAt ?? "") >= FIRST_POLL_MS - 5_000);
    for (const s of queued) {
      if (now - Date.parse(s.postedAt ?? "") > SEARCH_DEADLINE_MS) {
        s.state = "failed";
        if (s.tag.startsWith("dir:")) settleFailed(run, s.tag.slice(4));
      }
    }
    // A different handful each time, so none waits behind the others.
    const batch = ripe
      .filter((s) => s.state === "queued")
      .sort(() => Math.random() - 0.5)
      .slice(0, COLLECT_PER_STEP);
    const got = await Promise.all(batch.map((s) => provider.collect(s.taskId!)));
    got.forEach((res, n) => {
      const s = batch[n] as Held;
      if ("pending" in res) return;
      if ("error" in res) {
        s.state = "failed";
        if (s.tag.startsWith("dir:")) settleFailed(run, s.tag.slice(4));
        return;
      }
      s.state = "done";
      if (s.tag.startsWith("dir:")) settleDirectory(run, s.tag.slice(4), res.items);
      else s.items = res.items;
    });
    if (run.searches.some((s) => s.state === "queued")) {
      // The open-search results stay on the run until the rest are in (they are dropped at settle time).
      if (got.some((r) => !("pending" in r))) return done(0);
      // A few searches can sit in the standard queue for many minutes: read the pages already found meanwhile.
      if (!run.listings.some((l) => l.status === "found" && l.page === "pending")) return done(mock ? 1000 : POLL_MS);
    } else {
      settleOpenSearches(run);
      run.phase = "verify";
      const failed = run.searches.filter((s) => s.state === "failed").length;
      if (failed) run.notes = [...run.notes, `${failed} search${failed === 1 ? "" : "es"} didn't come back; ${failed === 1 ? "that directory shows" : "those directories show"} as can't check.`];
      return done(0);
    }
  }

  // 3 · Read listing pages and compare.
  const waiting = run.listings.filter((l) => l.status === "found" && l.page === "pending").slice(0, PAGES_PER_STEP);
  if (waiting.length) {
    for (const l of waiting) {
      if (l.url && /google\.com\/goto/.test(l.url)) l.url = (await provider.resolve(l.url)) ?? l.url;
    }
    const readable = waiting.filter((l) => l.url && !/google\.com\/goto/.test(l.url));
    let reads: Awaited<ReturnType<CitationProvider["pages"]>> = [];
    try {
      reads = await provider.pages(
        readable.map((l) => l.url!),
        run.nap,
      );
    } catch (e) {
      run.notes = [...new Set([...run.notes, `Some listing pages couldn't be read (${e instanceof Error ? e.message : "request failed"}); their details come from Google's snippet.`])];
    }
    bill(run, "Listing pages", reads.filter((r) => r.cost > 0).length, reads.reduce((s, r) => s + r.cost, 0));
    // Pages the reader couldn't get into: one free direct try each.
    const direct = await Promise.all(readable.map((l, i) => (reads[i]?.capture ? Promise.resolve(null) : provider.fetchDirect(l.url!))));
    const place = placeWords(run.nap.address);
    for (const l of waiting) {
      const i = readable.indexOf(l);
      const cap = i >= 0 ? (reads[i]?.capture ?? direct[i] ?? null) : null;
      const about = cap && pageIsAbout(cap, run.nap);
      const facts = about ? readPage(cap, run.nap.name, domainOf(l.url), place) : null;
      // The page is another branch, or a namesake in another town: not this business's listing.
      if (facts?.address && otherPlace(run.nap.address, facts.address)) {
        const d = DIRECTORY[l.dir];
        Object.assign(l, { status: d?.absent === "unknown" ? "unchecked" : "missing", page: undefined, fields: undefined, url: undefined, title: undefined, snippet: undefined, match: undefined } satisfies Partial<Listing>);
        continue;
      }
      l.page = facts ? "read" : "blocked";
      l.fields = hideFields(l.dir, compareListing(run.nap, facts, { title: l.title ?? "", text: l.snippet ?? "" }));
    }
    return done(0);
  }

  run.status = "done";
  run.phase = "done";
  return done(0);
}

/** Details a directory never shows (Angi has no website field) are unknown, not missing. */
function hideFields(dir: string, fields: Record<Field, FieldCheck>): Record<Field, FieldCheck> {
  const hides = DIRECTORY[dir]?.hides ?? [];
  const out = { ...fields };
  for (const f of hides) if (out[f].state === "missing") out[f] = { state: "unknown" };
  return out;
}

function settleFailed(run: CitationRun, dir: string) {
  const l = run.listings.find((x) => x.dir === dir);
  if (l && l.status === "pending") l.status = "failed";
}

/** Run a whole check in this process, step after step. For the CLI; the app and MCP go through D1 instead. */
export async function runToEnd(run: CitationRun, provider: CitationProvider, sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))): Promise<CitationRun> {
  let current = run;
  for (let n = 0; n < 400 && current.status === "running"; n++) {
    const s = await step(current, provider);
    current = s.run;
    if (s.waitMs) await sleep(s.waitMs);
  }
  return current;
}
