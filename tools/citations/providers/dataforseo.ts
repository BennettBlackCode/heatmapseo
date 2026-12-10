/**
 * DataForSEO adapter for the citation check.
 *
 * Checked against the live API on 2026-12-01:
 *
 *   Searches   POST /v3/serp/google/organic/task_post (up to 100 tasks a call)
 *              GET  /v3/serp/google/organic/task_get/advanced/<id> (free)
 *              Standard queue: $0.0006 a search, $0.003 with `site:` (operators
 *              are billed 5×). Results took about 2.5 minutes. Live costs
 *              $0.002 / $0.01 and its result links come back as Google
 *              redirects (google.com/goto?url=…); queued results carry the real
 *              URL. Either way `breadcrumb` names the site.
 *   Pages      POST /v3/on_page/instant_pages, up to 20 URLs a call (no more
 *              than 5 on one domain). $0.00015 a page without JavaScript.
 *              `custom_js` runs on the parsed page (no browser: no
 *              NodeList.forEach) and its return value comes back as
 *              `custom_js_response`, which is how the JSON-LD, tel: links and
 *              visible text get out. Yelp answers 403; many others load.
 *   Profile    POST /v3/business_data/google/my_business_info/live, $0.0054.
 *
 * A billed call is never retried: a retry is a second charge.
 */
import type { Business } from "@/tools/geogrid/types";
import { captureFromHtml, domainOf, type PageCapture } from "../match";
import { PAGES_PER_CALL, type CitationProvider, type Collected, type PageRead, type Posted, type SearchItem } from "./provider";

const API = "https://api.dataforseo.com/v3";
const TIMEOUT_MS = 60_000;
const US = 2840;

/**
 * Runs inside each listing page. Old-style JS on purpose: the page reader's
 * engine has no NodeList.forEach and no arrow functions were tested. Returns
 * JSON-LD, tel: links, microdata, outbound links and the visible text.
 */
export const PAGE_SCRIPT = [
  'var o={ld:[],tel:[],ip:{},out:[],t:"",title:document.title||""};',
  'var s=document.querySelectorAll(\'script[type="application/ld+json"]\');for(var i=0;i<s.length&&i<8;i++)o.ld.push((s[i].textContent||"").slice(0,8000));',
  'var a=document.querySelectorAll("a[href]");for(var i=0;i<a.length&&o.out.length<300;i++){var h=a[i].getAttribute("href")||"";if(h.indexOf("tel:")===0){if(o.tel.length<8)o.tel.push(h)}else if(h.indexOf("http")===0){var m=h.match(/[?&](?:url|u|to|target|dest|website)=([^&]+)/i);if(m){try{h=decodeURIComponent(m[1])}catch(e){}}o.out.push(h.slice(0,200))}}',
  'var k=["name","telephone","streetAddress","addressLocality","addressRegion","postalCode","url"];for(var i=0;i<k.length;i++){var e=document.querySelector(\'[itemprop="\'+k[i]+\'"]\');if(e)o.ip[k[i]]=(e.getAttribute("content")||e.getAttribute("href")||e.textContent||"").replace(/\\s+/g," ").trim().slice(0,200)}',
  'var b=document.body;o.t=((b&&(b.innerText||b.textContent))||"").replace(/\\s+/g," ").slice(0,12000);o;',
].join("");

interface DfsTask {
  id?: string;
  status_code?: number;
  status_message?: string;
  cost?: number;
  data?: { tag?: string; url?: string };
  result?: (Record<string, unknown> | null)[] | null;
}
interface DfsResponse {
  status_code?: number;
  status_message?: string;
  tasks?: DfsTask[];
}

/** 20100 Task Created, 40601 Task Handed, 40602 Task in Queue. */
const inProgress = (t: DfsTask) => t.status_code === 20100 || t.status_code === 40601 || t.status_code === 40602;
const isNoResults = (t: DfsTask) => t.status_code === 40102 || /no search results/i.test(t.status_message ?? "");

/** "https://m.yelp.com › biz › radiant-plumbing…" → "m.yelp.com". */
const breadcrumbHost = (b: unknown) => (typeof b === "string" ? domainOf(b.split("›")[0].trim()) : "");

export function itemsFrom(result: Record<string, unknown> | null | undefined): SearchItem[] {
  const items = (result?.items as Record<string, unknown>[] | null | undefined) ?? [];
  return items
    .filter((it) => it.type === "organic" && typeof it.url === "string")
    .map((it) => {
      const url = it.url as string;
      const host = domainOf(url);
      return { url, host: host === "google.com" ? breadcrumbHost(it.breadcrumb) || host : host, title: String(it.title ?? ""), snippet: String(it.description ?? "") };
    });
}

export function createDataForSeoCitations(login: string, password: string): CitationProvider {
  const auth = `Basic ${btoa(`${login}:${password}`)}`;

  async function call(method: "GET" | "POST", path: string, body?: unknown): Promise<DfsResponse> {
    const res = await fetch(`${API}${path}`, {
      method,
      headers: { Authorization: auth, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status === 401) throw new Error("DataForSEO rejected the login. Check DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD.");
    if (!res.ok) throw new Error(`DataForSEO HTTP ${res.status}`);
    const json = (await res.json()) as DfsResponse;
    if (json.status_code !== 20000) throw new Error(json.status_message || `DataForSEO status ${json.status_code}`);
    return json;
  }

  return {
    id: "dataforseo",

    async post(requests) {
      const json = await call(
        "POST",
        "/serp/google/organic/task_post",
        requests.map((r) => ({ keyword: r.keyword, location_code: US, language_code: "en", depth: r.depth, tag: r.tag })),
      );
      const tasks = json.tasks ?? [];
      return requests.map((r, n): Posted => {
        const t = tasks.find((x) => x.data?.tag === r.tag) ?? tasks[n];
        const cost = typeof t?.cost === "number" ? t.cost : 0;
        return t?.status_code === 20100 && t.id ? { tag: r.tag, taskId: t.id, cost } : { tag: r.tag, error: t?.status_message || "The search wasn't accepted", cost };
      });
    },

    async collect(taskId): Promise<Collected> {
      try {
        const t = (await call("GET", `/serp/google/organic/task_get/advanced/${encodeURIComponent(taskId)}`)).tasks?.[0];
        if (!t || inProgress(t)) return { pending: true };
        if (isNoResults(t)) return { items: [] };
        if (t.status_code !== 20000) return { error: t.status_message || `status ${t.status_code}` };
        return { items: itemsFrom(t.result?.[0]) };
      } catch (e) {
        // A dropped poll is free to repeat.
        return e instanceof Error && /rejected the login/.test(e.message) ? { error: e.message } : { pending: true };
      }
    },

    async pages(urls) {
      const out: PageRead[] = urls.map((url) => ({ url, cost: 0 }));
      if (!urls.length) return out;
      const json = await call(
        "POST",
        "/on_page/instant_pages",
        urls.slice(0, PAGES_PER_CALL).map((url) => ({ url, custom_js: PAGE_SCRIPT, accept_language: "en-US" })),
      );
      (json.tasks ?? []).forEach((t, n) => {
        const i = urls.indexOf(t.data?.url ?? "") >= 0 ? urls.indexOf(t.data!.url!) : n;
        if (!out[i]) return;
        out[i].cost += typeof t.cost === "number" ? t.cost : 0;
        const item = (t.result?.[0]?.items as Record<string, unknown>[] | undefined)?.[0];
        const status = typeof item?.status_code === "number" ? item.status_code : undefined;
        out[i].status = status;
        const cap = item?.custom_js_response;
        if (status && status < 400 && cap && typeof cap === "object") out[i].capture = cap as PageCapture;
      });
      return out;
    },

    async resolve(url) {
      try {
        const u = new URL(url);
        if (u.hostname === "google.com") u.hostname = "www.google.com";
        const res = await fetch(u, { redirect: "manual", signal: AbortSignal.timeout(10_000) });
        const to = res.headers.get("location");
        return to && /^https?:\/\//.test(to) && !/google\.com\/goto/.test(to) ? to : null;
      } catch {
        return null;
      }
    },

    async fetchDirect(url) {
      try {
        const res = await fetch(url, {
          headers: { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36", Accept: "text/html", "Accept-Language": "en-US,en;q=0.9" },
          redirect: "follow",
          signal: AbortSignal.timeout(8_000),
        });
        if (!res.ok || !/html/i.test(res.headers.get("content-type") ?? "")) return null;
        return captureFromHtml((await res.text()).slice(0, 1_500_000));
      } catch {
        return null;
      }
    },

    async profile(business: Business) {
      const keyword = business.placeId ? `place_id:${business.placeId}` : business.cid ? `cid:${business.cid}` : business.name;
      const where = !business.placeId && !business.cid ? { location_coordinate: `${business.lat},${business.lng},20000` } : { location_code: US };
      const t = (await call("POST", "/business_data/google/my_business_info/live", [{ keyword, ...where, language_code: "en" }])).tasks?.[0];
      const cost = typeof t?.cost === "number" ? t.cost : 0;
      const item = (t?.result?.[0]?.items as Record<string, unknown>[] | undefined)?.[0];
      return { phone: String(item?.phone ?? ""), website: String(item?.domain ?? item?.url ?? ""), address: String(item?.address ?? ""), cost };
    },
  };
}
