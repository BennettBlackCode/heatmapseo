import assert from "node:assert/strict";
import { test } from "node:test";
import { directoriesFor, directoryOfHost, verticalOf } from "../tools/citations/directories";
import { captureFromHtml, compareAddress, compareListing, findAddresses, findPhones, nameScore, phoneDigits, pickListing, placeWords, readPage, sameName, textHasAddress } from "../tools/citations/match";
import type { CitationProvider, SearchItem } from "../tools/citations/providers/provider";
import { buildReport, compareRuns, verdictOf } from "../tools/citations/report";
import { newRun, normalizeInput, searchName, searchesFor, step } from "../tools/citations/run";
import type { CitationRun, Listing, Nap } from "../tools/citations/types";
import { memoryDb } from "./d1.mjs";

const NAP: Nap = { name: "Radiant Plumbing, Air Conditioning, & Electrical", address: "901 Reinli St, Austin, TX 78751", phone: "(512) 690-4932", website: "radiantplumbing.com" };
const BUSINESS = { id: "ChIJradiant", name: NAP.name, address: NAP.address, lat: 30.32, lng: -97.71, category: "Plumber" };
const place = placeWords(NAP.address);

test("phone numbers are read in every common format", () => {
  assert.equal(phoneDigits("+1 (512) 690-4932"), "5126904932");
  assert.equal(phoneDigits("15126904932"), "5126904932");
  assert.equal(phoneDigits("690-4932"), "");
  assert.deepEqual(findPhones("Call +15126904932 or 512.690.4932, fax (512) 555-0100. Since 1999."), ["5126904932", "5125550100"]);
  assert.deepEqual(findPhones("Open 24 hours, 144 photos"), []);
});

test("addresses match through abbreviations and suites, and differ on number or zip", () => {
  assert.equal(compareAddress(NAP.address, "901 Reinli Street, Austin, Texas 78751"), "same");
  assert.equal(compareAddress(NAP.address, "901 Reinli St Ste 200, Austin, TX 78751"), "same");
  assert.equal(compareAddress(NAP.address, "901 REINLI ST. AUSTIN, TX"), "same");
  assert.equal(compareAddress(NAP.address, "1113 Reinli St, Austin, TX 78751"), "different");
  assert.equal(compareAddress(NAP.address, "901 Reinli St, Austin, TX 78752"), "different");
  assert.equal(compareAddress(NAP.address, "901 Lamar Blvd, Austin, TX 78751"), "different");
  assert.equal(compareAddress(NAP.address, "Austin, TX"), "unclear");
  assert.equal(compareAddress("2110 S Lamar Blvd, Austin, TX 78704", "2110 South Lamar Boulevard, Austin TX 78704"), "same");
  // A service-area business shows no street: only the city can be compared.
  assert.equal(compareAddress("Austin, TX", "Serving Austin, TX"), "same");
  assert.equal(compareAddress("Austin, TX", "Round Rock, TX"), "different");
});

test("street addresses are found in snippets and page text", () => {
  assert.deepEqual(findAddresses("RADIANT PLUMBING - 901 Reinli St, Austin, TX 78751, 144 Photos"), ["901 Reinli St, Austin, TX 78751"]);
  assert.ok(textHasAddress("Visit us at 901 Reinli Street in Austin", NAP.address));
  assert.ok(!textHasAddress("Founded 1999. 901 reviews. Reinli is a street.", NAP.address));
});

test("names: the distinctive word carries the match, trade words don't", () => {
  assert.ok(nameScore(NAP.name, "Radiant Plumbing & Air Conditioning - Austin", place) >= 0.8);
  assert.ok(nameScore(NAP.name, "Radiant Heat Repair near East Riverside", place) < 0.55);
  assert.ok(nameScore(NAP.name, "Efficient AC, Electric & Plumbing", place) <= 0.3);
  assert.ok(sameName(NAP.name, "Radiant Plumbing Air Conditioning and Electrical LLC", place));
  assert.ok(!sameName(NAP.name, "Radiant Plumbing & Air Conditioning - Austin", place), "a name without '& Electrical' is a NAP mismatch");
  assert.equal(searchName(NAP.name), "Radiant Plumbing");
  assert.equal(searchName("Joe's Pizza"), "Joe's Pizza");
});

test("the listing is picked over category pages that mention the business", () => {
  // Real yellowpages.com results for site:yellowpages.com "Radiant Plumbing" Austin.
  const items: SearchItem[] = [
    { url: "https://www.yellowpages.com/austin-tx/christianson-air-conditioning", host: "yellowpages.com", title: "Christianson air conditioning and plumbing in Austin, TX", snippet: "Radiant Plumbing, Air Conditioning, & Electrical. 901 Reinli St. Austin, TX. (15)." },
    { url: "https://www.yellowpages.com/austin-tx/bpp/radiant-plumbing-air-conditioning-472938593", host: "yellowpages.com", title: "Radiant Plumbing, Air Conditioning, & Electrical - Austin, TX 78751", snippet: "Radiant Austin is your top choice for plumbing, air conditioning, and electrical services in Austin." },
    { url: "https://www.yellowpages.com/austin-tx/dahl-plumbing", host: "yellowpages.com", title: "Best 30 Dahl Plumbing in Austin, TX with Reviews", snippet: "2.Radiant Plumbing, Air Conditioning, & Electrical. 901 Reinli St. Austin, TX." },
  ];
  assert.equal(pickListing(items, NAP)?.item.url, items[1].url);
  assert.equal(pickListing([items[0], items[2]], NAP), null, "category pages alone are not a listing");
  // A renamed listing still counts when its phone is the business's.
  const old: SearchItem = { url: "https://www.manta.com/c/m1/old-name", host: "manta.com", title: "Reinli Street Services - Austin", snippet: "Call (512) 690-4932." };
  assert.ok(pickListing([old], NAP));
});

test("a page's JSON-LD is read for this business, not a neighbour in the same page", () => {
  const ld = JSON.stringify([
    { "@type": "LocalBusiness", name: "Automotive Business Concepts", telephone: "210-555-0111", address: { streetAddress: "4014 Canyon Pkwy", addressLocality: "San Antonio", addressRegion: "TX", postalCode: "78259" } },
    { "@type": "Plumber", name: "Radiant Plumbing & Air Conditioning", telephone: "+1 512-690-4932", url: "https://www.radiantplumbing.com/", address: { streetAddress: "901 Reinli St", addressLocality: "Austin", addressRegion: "TX", postalCode: "78751" } },
  ]);
  const facts = readPage({ ld: [ld], t: "Radiant Plumbing & Air Conditioning 901 Reinli St (512) 690-4932 Other: 210-555-0111" }, NAP.name, "bbb.org", place);
  assert.equal(facts.name, "Radiant Plumbing & Air Conditioning");
  assert.deepEqual(facts.phones, ["5126904932"]);
  assert.match(facts.address ?? "", /901 Reinli St, Austin, TX 78751/);
  assert.ok(facts.sites.includes("radiantplumbing.com"));
  const fields = compareListing(NAP, facts, { title: "", text: "" });
  assert.equal(fields.phone.state, "ok");
  assert.equal(fields.address.state, "ok");
  assert.equal(fields.website.state, "ok");
  assert.equal(fields.name.state, "wrong");
  assert.equal(fields.name.from, "page");
});

test("field verdicts lean to unknown rather than a false wrong", () => {
  // Snippet only, with the business's own details.
  const snip = compareListing(NAP, null, { title: "RADIANT PLUMBING & AIR CONDITIONING - AUSTIN", text: "901 Reinli St, Austin, TX 78751, 144 Photos - 2.5 ⭐, +15126904932, Mon - Open 24 hours" });
  assert.equal(snip.phone.state, "ok");
  assert.equal(snip.phone.from, "snippet");
  assert.equal(snip.address.state, "ok");
  assert.equal(snip.website.state, "unknown", "a snippet that doesn't show the site says nothing about it");
  // Old phone in the snippet.
  assert.equal(compareListing(NAP, null, { title: "Radiant Plumbing", text: "Call (512) 555-0199 today" }).phone.state, "wrong");
  // A page full of other businesses' numbers, none ours and none attached to the listing.
  const busy = readPage({ t: "Radiant Plumbing. Nearby: Acme (512) 555-0101, Bolt (512) 555-0102" }, NAP.name, "yelp.com", place);
  assert.equal(compareListing(NAP, busy, { title: "", text: "" }).phone.state, "unknown");
  // A listing page (it has JSON-LD for the business) that shows no phone or website.
  const bare = readPage({ ld: [JSON.stringify({ "@type": "LocalBusiness", name: "Radiant Plumbing", address: "901 Reinli St, Austin, TX" })], t: "Radiant Plumbing & Air Conditioning, 901 Reinli St, Austin. Reviews." }, NAP.name, "hotfrog.com", place);
  const bareFields = compareListing(NAP, bare, { title: "", text: "" });
  assert.equal(bareFields.phone.state, "missing");
  assert.equal(bareFields.website.state, "missing");
  // A login wall or a script-only page that merely names the business proves nothing is missing.
  const wall = readPage({ t: "Radiant Plumbing, Air Conditioning & Electrical | Facebook. Log in or sign up to see more." }, NAP.name, "facebook.com", place);
  const wallFields = compareListing(NAP, wall, { title: "", text: "" });
  assert.equal(wallFields.phone.state, "unknown");
  assert.equal(wallFields.website.state, "unknown");
});

test("another branch or a namesake elsewhere isn't this listing", async () => {
  const { otherPlace } = await import("../tools/citations/match");
  assert.ok(otherPlace(NAP.address, "10927 Wye Dr, Ste 102, San Antonio, TX 78217"));
  assert.ok(otherPlace(NAP.address, "3421 Lode Rd, Placerville, CA 95667"));
  assert.ok(!otherPlace(NAP.address, "2908 San Gabriel Street, Austin, TX 78705"), "same town, other street: a wrong address, not another place");
  assert.ok(!otherPlace(NAP.address, "901 Reinli St"));
  const items: SearchItem[] = [{ url: "https://local.yahoo.com/info-1-radiant-san-antonio", host: "local.yahoo.com", title: "Radiant Plumbing & Air Conditioning - San Antonio", snippet: "10927 Wye Dr, San Antonio, TX 78217" }];
  assert.equal(pickListing(items, NAP), null);
});

test("a directory's own Organization block and a page of many tel: links aren't the business's details", () => {
  const org = JSON.stringify({ "@type": "Organization", name: "Better Business Bureau", telephone: "703-276-0100", address: { streetAddress: "4250 North Fairfax Drive", addressLocality: "Arlington", addressRegion: "VA" } });
  const facts = readPage({ ld: [org], tel: ["tel:7372584385", "tel:5125550101"], t: "Radiant Plumbing, Air Conditioning & Electrical 901 Reinli St Austin" }, NAP.name, "bbb.org", place);
  assert.equal(facts.address, null);
  assert.deepEqual(facts.phones, []);
  assert.equal(compareListing(NAP, facts, { title: "", text: "" }).phone.state, "unknown");
  assert.ok(sameName(NAP.name, "Radiant Plumbing, Air Conditioning, & Electrical in Austin , TX", place));
});

test("raw HTML gives the same capture as the in-page script", () => {
  const html = `<html><head><title>Radiant Plumbing | Hotfrog</title><script type="application/ld+json">{"@type":"LocalBusiness","name":"Radiant Plumbing","telephone":"5126904932"}</script></head>
  <body><h1>Radiant Plumbing</h1><a href="tel:+15126904932">Call</a><a href="https://www.hotfrog.com/redir?url=https%3A%2F%2Fradiantplumbing.com%2F">Website</a><script>var x = "(512) 555-0000";</script><p>901 Reinli St &amp; more</p></body></html>`;
  const cap = captureFromHtml(html);
  assert.equal(cap.ld?.length, 1);
  assert.deepEqual(cap.tel, ["tel:+15126904932"]);
  assert.ok(cap.out?.some((u) => u.startsWith("https://radiantplumbing.com")));
  assert.ok(!cap.t?.includes("555-0000"), "script text is not page text");
  assert.ok(cap.t?.includes("901 Reinli St & more"));
});

test("directories fit the kind of business", () => {
  assert.equal(verticalOf("Plumber"), "home");
  assert.equal(verticalOf("Italian restaurant"), "restaurant");
  assert.equal(verticalOf("Dentist"), "medical");
  const plumber = directoriesFor("Plumber").map((d) => d.id);
  assert.ok(plumber.includes("angi") && plumber.includes("homeadvisor") && !plumber.includes("tripadvisor") && !plumber.includes("opentable"));
  const diner = directoriesFor("Restaurant").map((d) => d.id);
  assert.ok(diner.includes("tripadvisor") && !diner.includes("angi"));
  assert.ok(directoriesFor("Plumber", "core").every((d) => d.weight >= 5));
  assert.equal(directoryOfHost("m.yelp.com")?.id, "yelp");
  assert.equal(directoryOfHost("cylex-usa.com")?.id, "cylex");
  assert.equal(directoryOfHost("notyelp.com"), null);
});

test("input is tidied and bad phones refused", () => {
  const input = normalizeInput({ business: BUSINESS, nap: { ...NAP, phone: "512.690.4932", website: "https://www.RadiantPlumbing.com/austin" } });
  assert.equal(input.nap.phone, "(512) 690-4932");
  assert.equal(input.nap.website, "radiantplumbing.com");
  assert.equal(input.tier, "all");
  assert.throws(() => normalizeInput({ business: BUSINESS, nap: { ...NAP, phone: "12345" } }), /10-digit/);
  const searches = searchesFor(input.nap, ["yelp", "bbb"]);
  assert.deepEqual(
    searches.map((s) => s.keyword),
    ['site:yelp.com "Radiant Plumbing" Austin', 'site:bbb.org "Radiant Plumbing" Austin', '"Radiant Plumbing" Austin'],
  );
});

const listing = (dir: string, over: Partial<Listing> = {}): Listing => ({ dir, status: "found", page: "read", fields: { name: { state: "ok" }, address: { state: "ok" }, phone: { state: "ok" }, website: { state: "ok" } }, ...over });

test("the score weighs directories and never counts what couldn't be checked", () => {
  const all = buildReport({ listings: [listing("yelp"), listing("bbb")] });
  assert.equal(all.score, 100);
  const half = buildReport({ listings: [listing("yelp"), { dir: "bbb", status: "missing" }, { dir: "bing", status: "unchecked" }] });
  // Yelp 10 earned of Yelp 10 + BBB 8; Bing doesn't count.
  assert.equal(half.score, Math.round((10 / 18) * 100));
  assert.equal(half.live, 1);
  assert.equal(half.checked, 2);
  assert.equal(half.unchecked, 1);
  const wrongPhone = listing("yelp", { fields: { name: { state: "ok" }, address: { state: "ok" }, phone: { state: "wrong", seen: "(512) 555-0199", from: "snippet" }, website: { state: "unknown" } } });
  const r = buildReport({ listings: [wrongPhone] });
  assert.equal(verdictOf(wrongPhone), "fix");
  // Half for being listed, plus half of 2 right out of 3 known details.
  assert.equal(r.score, Math.round((0.5 + 0.5 * (2 / 3)) * 100));
  assert.equal(r.fields.find((f) => f.field === "phone")?.wrong, 1);
  assert.equal(r.fields.find((f) => f.field === "website")?.unknown, 1);
});

test("re-runs say what got fixed and what broke", () => {
  const before = { listings: [listing("yelp", { fields: { ...listing("yelp").fields!, phone: { state: "wrong", seen: "x" } } }), { dir: "bbb", status: "missing" } as Listing, listing("manta")] };
  const now = { listings: [listing("yelp"), listing("bbb"), { dir: "manta", status: "missing" } as Listing] };
  assert.deepEqual(
    compareRuns(before, now).map((c) => [c.dir, c.kind, c.fields]),
    [
      ["yelp", "fixed", ["phone"]],
      ["bbb", "new", undefined],
      ["manta", "lost", undefined],
    ],
  );
});

/** A provider that answers at once: Yelp is found (old phone), BBB isn't, Bing is never searched. `slow` searches stay queued. */
function fakeProvider(calls: string[]): CitationProvider {
  return {
    id: "dataforseo",
    async post(requests) {
      calls.push(`post ${requests.length}`);
      return requests.map((r) => ({ tag: r.tag, taskId: `t-${r.tag}`, cost: r.tag.startsWith("dir:") ? 0.003 : 0.0012 }));
    },
    async collect(taskId) {
      calls.push(`collect ${taskId}`);
      if (taskId === "t-dir:yelp") return { items: [{ url: "https://www.yelp.com/biz/radiant-plumbing-austin", host: "www.yelp.com", title: "Radiant Plumbing & Air Conditioning - Austin - Yelp", snippet: "901 Reinli St, Austin, TX 78751 (512) 555-0199" }] };
      if (taskId === "t-name") return { items: [{ url: "https://www.buildzoom.com/contractor/radiant", host: "buildzoom.com", title: "Radiant Plumbing | BuildZoom", snippet: "(512) 690-4932" }] };
      return { items: [] };
    },
    async pages(urls) {
      calls.push(`pages ${urls.length}`);
      return urls.map((url) => ({ url, status: 403, cost: 0.00015 }));
    },
    resolve: async (u) => u,
    fetchDirect: async () => null,
    profile: async () => ({ phone: "", website: "", address: "", cost: 0 }),
  };
}

test("a run steps from searches to verdicts, billing each call once", async () => {
  const input = normalizeInput({ business: BUSINESS, nap: NAP, tier: "core" });
  let run: CitationRun = newRun("run1", input, "dataforseo", "2026-12-01T00:00:00Z");
  assert.ok(run.listings.some((l) => l.dir === "bing" && l.status === "unchecked"), "Bing Places is can't-check from the start");
  assert.ok(!run.searches.some((s) => s.tag === "dir:bing"), "and never searched");
  const calls: string[] = [];
  const provider = fakeProvider(calls);
  let t = Date.parse(run.createdAt);
  let billed = 0;
  for (let n = 0; n < 20 && run.status === "running"; n++) {
    const s = await step(run, provider, t);
    billed += s.billed;
    run = s.run;
    t += Math.max(s.waitMs, 1000);
  }
  assert.equal(run.status, "done");
  assert.equal(calls.filter((c) => c.startsWith("post")).length, 1, "every search goes in one queue call");
  assert.equal(new Set(calls.filter((c) => c.startsWith("collect"))).size, run.searches.length);
  const yelp = run.listings.find((l) => l.dir === "yelp")!;
  assert.equal(yelp.status, "found");
  assert.equal(yelp.page, "blocked");
  assert.equal(yelp.fields?.phone.state, "wrong");
  assert.equal(yelp.fields?.phone.seen, "(512) 555-0199");
  assert.equal(run.listings.find((l) => l.dir === "bbb")?.status, "missing");
  assert.equal(run.listings.find((l) => l.dir === "apple")?.status, "unchecked", "a miss on Apple Maps is can't check, not not listed");
  assert.equal(run.others[0]?.domain, "buildzoom.com");
  assert.equal(run.others[0]?.phone, "ok");
  assert.ok(Math.abs(billed - run.cost) < 1e-9, "what each step billed adds up to the run's cost");
  assert.ok(run.searches.every((s) => !("items" in s)), "raw results aren't kept on the stored run");
  assert.ok(run.cost <= run.estimate + 1e-9, "the estimate is an upper bound");
});

test("migration 0008 creates the citation table", async () => {
  const db = memoryDb();
  await db.prepare("INSERT INTO citation_runs (id, created_at, updated_at, business_key, status, summary, data) VALUES ('a', 'x', 'x', 'b', 'running', '{}', '{}')").run();
  const lease = await db.prepare("UPDATE citation_runs SET lease = 't', lease_at = 'x' WHERE id = 'a' AND (lease IS NULL OR lease_at < 'w')").run();
  assert.equal(lease.meta?.changes, 1);
  const again = await db.prepare("UPDATE citation_runs SET lease = 'u', lease_at = 'y' WHERE id = 'a' AND (lease IS NULL OR lease_at < 'w')").run();
  assert.equal(again.meta?.changes, 0, "a second request can't take a fresh lease");
});
