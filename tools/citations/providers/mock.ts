/**
 * Demo data for the citation check: no network, nothing billed. Every answer is
 * worked out from the business's name and the directory, so the same business
 * gets the same listings every time, with the usual mess of a real business:
 * an old phone number here, a name without "& Electrical" there, a page that
 * blocks robots.
 */
import type { Business } from "@/tools/geogrid/types";
import { DIRECTORY, directoryOfHost } from "../directories";
import { cityOf, domainOf, fmtPhone, phoneDigits, type PageCapture } from "../match";
import type { Nap } from "../types";
import type { CitationProvider, Collected, PageRead, SearchItem } from "./provider";

/** Small stable hash, 0–99. */
function roll(...parts: string[]) {
  let h = 2166136261;
  for (const ch of parts.join("|")) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return (h >>> 0) % 100;
}

const slug = (s: string) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const READY_MS = 2500;

interface Variant {
  listed: boolean;
  name: string;
  phone: string;
  address: string;
  website: boolean;
  blocked: boolean;
}

/** What one directory shows for this business. */
function variant(nap: Nap, dir: string): Variant {
  const p = phoneDigits(nap.phone) || "5125550100";
  const oldPhone = `${p.slice(0, 6)}${String((+p.slice(6) + 4127) % 10000).padStart(4, "0")}`;
  const words = nap.name.split(/\s+/);
  const shortName = words.length > 2 ? words.slice(0, Math.max(2, words.length - 2)).join(" ").replace(/[,&]$/, "") : nap.name;
  const num = nap.address.match(/^\d+/)?.[0];
  const oldAddress = num ? nap.address.replace(/^\d+/, String(+num + 212)) : nap.address;
  const weight = DIRECTORY[dir]?.weight ?? 3;
  return {
    // Big directories are more likely to have the business.
    listed: roll(nap.name, dir, "listed") < 48 + weight * 5,
    name: roll(nap.name, dir, "name") < 22 ? shortName : nap.name,
    phone: roll(nap.name, dir, "phone") < 16 ? oldPhone : p,
    address: roll(nap.name, dir, "address") < 12 ? oldAddress : nap.address,
    website: roll(nap.name, dir, "web") >= 20,
    blocked: dir === "yelp" || roll(nap.name, dir, "blocked") < 22,
  };
}

const encode = (o: unknown) => `mock_${encodeURIComponent(JSON.stringify(o))}`;
function decode<T>(id: string): T | null {
  try {
    return JSON.parse(decodeURIComponent(id.slice(5))) as T;
  } catch {
    return null;
  }
}

function listingUrl(nap: Nap, dir: string) {
  const d = DIRECTORY[dir];
  const city = slug(cityOf(nap.address) || "city");
  return `https://www.${d.domain}/biz/${slug(nap.name)}-${city}`;
}

function resultsFor(tag: string, nap: Nap): SearchItem[] {
  const city = cityOf(nap.address) || "your city";
  const site = domainOf(nap.website);
  if (tag.startsWith("dir:")) {
    const dir = tag.slice(4);
    const d = DIRECTORY[dir];
    if (!d) return [];
    const v = variant(nap, dir);
    const listPage: SearchItem = { url: `https://www.${d.domain}/search/plumbers-${slug(city)}`, host: d.domain, title: `Best 30 near ${city} - ${d.name}`, snippet: `1. ${nap.name}. ${nap.address.split(",")[0]} ...` };
    if (!v.listed) return roll(nap.name, dir, "list") < 50 ? [listPage] : [];
    return [{ url: listingUrl(nap, dir), host: d.domain, title: `${v.name} - ${city} - ${d.name}`, snippet: `${v.name}, ${v.address}. ${fmtPhone(v.phone)}. Open 24 hours.` }, listPage];
  }
  const others: SearchItem[] = [
    { url: `https://www.buildzoom.com/contractor/${slug(nap.name)}`, host: "buildzoom.com", title: `${nap.name} | ${city} | BuildZoom`, snippet: `License, reviews and projects for ${nap.name}. ${fmtPhone(phoneDigits(nap.phone))}.` },
    { url: `https://www.bizapedia.com/tx/${slug(nap.name)}.html`, host: "bizapedia.com", title: `${nap.name} in ${city} - Bizapedia`, snippet: `${nap.name} is a business entity filed in ${city}. Phone ${fmtPhone(variant(nap, "bizapedia").phone)}.` },
    { url: `https://www.homeyou.com/${slug(city)}/${slug(nap.name)}`, host: "homeyou.com", title: `${nap.name} - ${city} - Homeyou`, snippet: `${nap.name} serves ${city} and nearby. Read reviews.` },
  ];
  if (site) others.push({ url: `https://${site}/`, host: site, title: nap.name, snippet: "Our own site." });
  return others;
}

export const mockCitations: CitationProvider = {
  id: "mock",

  async post(requests, nap) {
    const t = Date.now();
    return requests.map((r) => ({ tag: r.tag, taskId: encode({ tag: r.tag, nap, t }), cost: 0 }));
  },

  async collect(taskId): Promise<Collected> {
    const task = decode<{ tag: string; nap: Nap; t: number }>(taskId);
    if (!task) return { error: "Unknown task" };
    if (Date.now() - task.t < READY_MS) return { pending: true };
    return { items: resultsFor(task.tag, task.nap) };
  },

  async pages(urls, nap) {
    return urls.map((url): PageRead => {
      const dir = directoryOfHost(domainOf(url))?.id;
      if (!dir) return { url, status: 404, cost: 0 };
      const v = variant(nap, dir);
      if (v.blocked) return { url, status: 403, cost: 0 };
      const site = domainOf(nap.website);
      const [street, ...rest] = v.address.split(",").map((s) => s.trim());
      const [region, zip] = (rest[1] ?? "").split(" ");
      const ld = JSON.stringify({ "@context": "https://schema.org", "@type": "LocalBusiness", name: v.name, telephone: fmtPhone(v.phone), address: { "@type": "PostalAddress", streetAddress: street, addressLocality: rest[0] ?? "", addressRegion: region ?? "", postalCode: zip ?? "" } });
      const capture: PageCapture = { ld: [ld], tel: [`tel:+1${v.phone}`], ip: {}, out: v.website && site ? [`https://${site}/`] : [], title: v.name, t: `${v.name} ${v.address} ${fmtPhone(v.phone)} ${v.website && site ? site : ""} Reviews Photos Hours` };
      return { url, status: 200, capture, cost: 0 };
    });
  },

  resolve: async (url) => url,
  fetchDirect: async () => null,

  async profile(business: Business) {
    const n = roll(business.name, "phone");
    return { phone: fmtPhone(`512555${String(1000 + n * 37).slice(0, 4)}`), website: `${slug(business.name).split("-").slice(0, 2).join("")}.com`, address: business.address, cost: 0 };
  },
};
