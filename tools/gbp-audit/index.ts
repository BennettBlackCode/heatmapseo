import type { Tool } from "@/core/tool";
import { estimateUsd, searchLimit } from "./cost";
import { createDataForSeoAuditProvider } from "./providers/dataforseo";
import { createMockAuditProvider } from "./providers/mock";
import type { AuditProvider } from "./providers/provider";
import { buildReport } from "./report";
import { ADDONS, clampCount, MAX_COMPETITORS, refOf, sameListing, type AddonId, type Audit, type BusinessRef, type GbpAuditInput, type Profile } from "./types";

const ADDON_NAME: Record<AddonId, string> = { reviews: "Newest reviews", posts: "Posts", qa: "Q&A" };
type Extras = Pick<Profile, "recent" | "posts" | "qa">;

/**
 * Run one audit: the business's profile, its competitors' profiles, and the
 * add-on lookups for all of them.
 *
 * Every paid call is made exactly once. A competitor that can't be loaded, or
 * an add-on that doesn't come back, is noted and left out; only a missing
 * profile for the audited business itself fails the audit.
 */
export async function runAudit(input: GbpAuditInput, provider: AuditProvider): Promise<Audit> {
  const { business } = input;
  const at = input.at ?? new Date().toISOString();
  const addons = ADDONS.filter((a) => (input.addons ?? ADDONS).includes(a));
  const notes: string[] = [];
  const missing: Record<AddonId, string[]> = { reviews: [], posts: [], qa: [] };
  const failed = new Set<AddonId>();
  const subjectRef: BusinessRef = { ...refOf(business), rating: business.rating, reviews: business.reviews };

  /** The add-ons for a batch of listings, started together. One entry per listing. */
  const extrasFor = async (refs: BusinessRef[]): Promise<Extras[]> => {
    const none = refs.map(() => undefined);
    const guard = <T,>(addon: AddonId, run: () => Promise<(T | undefined)[]>) =>
      !addons.includes(addon) || !refs.length
        ? Promise.resolve<(T | undefined)[]>(none)
        : run().catch((e) => {
            failed.add(addon);
            notes.push(`${ADDON_NAME[addon]} couldn't be loaded: ${e instanceof Error ? e.message : "request failed"}.`);
            return none as (T | undefined)[];
          });
    const [recent, posts, qa] = await Promise.all([
      guard("reviews", () => provider.recent(refs, at)),
      guard("posts", () => provider.posts(refs, at)),
      guard("qa", () => provider.qa(refs, at)),
    ]);
    return refs.map((ref, i) => {
      for (const [addon, got] of [["reviews", recent[i]], ["posts", posts[i]], ["qa", qa[i]]] as const) {
        if (addons.includes(addon) && got === undefined && !failed.has(addon)) missing[addon].push(ref.name);
      }
      return { recent: recent[i], posts: posts[i], qa: qa[i] };
    });
  };

  // The business's own add-ons need nothing from its profile, so both start now.
  const subjectExtras = extrasFor([subjectRef]);
  const [subjectCore, [ownExtras]] = await Promise.all([provider.profile(subjectRef, at), subjectExtras]);
  const subject: Profile = { ...subjectCore, ...ownExtras };

  let refs: BusinessRef[];
  const given = input.competitors?.filter((c) => c?.name && !sameListing(c, subjectRef) && !sameListing(c, refOf(subject))).slice(0, MAX_COMPETITORS);
  if (given) refs = given;
  else {
    const count = clampCount(input.competitorCount);
    try {
      refs = (await provider.nearby(subject, searchLimit(count))).filter((c) => !sameListing(c, subjectRef) && !sameListing(c, refOf(subject))).slice(0, count);
      if (!refs.length) notes.push("No nearby competitors were found in this category.");
    } catch (e) {
      refs = [];
      notes.push(`The competitor search failed: ${e instanceof Error ? e.message : "request failed"}.`);
    }
  }

  const [profiles, extras] = await Promise.all([Promise.allSettled(refs.map((ref) => provider.profile(ref, at))), extrasFor(refs)]);
  const competitors: Profile[] = [];
  profiles.forEach((res, i) => {
    if (res.status === "fulfilled") competitors.push({ ...res.value, ...extras[i] });
    else notes.push(`${refs[i].name} couldn't be loaded.`);
  });

  for (const a of addons) if (missing[a].length) notes.push(`${ADDON_NAME[a]} didn't come back in time for ${missing[a].join(", ")}.`);

  const costLines = provider.costLines();
  const audit: Audit = {
    id: crypto.randomUUID().replace(/-/g, "").slice(0, 10),
    createdAt: at,
    provider: provider.id,
    business: { ...business, rating: subject.rating ?? business.rating, reviews: subject.reviews ?? business.reviews, category: subject.category ?? business.category, placeId: subject.placeId ?? business.placeId, cid: subject.cid ?? business.cid },
    subject,
    competitors,
    competitorSource: given ? (input.competitorSource ?? "given") : "nearby",
    sourceKeyword: given ? input.sourceKeyword : undefined,
    addons,
    cost: +costLines.reduce((s, l) => s + l.usd, 0).toFixed(6),
    costLines,
    notes,
    score: 0,
  };
  return { ...audit, score: buildReport(audit).score };
}

/**
 * The GBP audit as a core Tool (for the CLI / MCP surfaces).
 * `ctx.keys.dataforseo` is "login:password"; without it the demo provider runs.
 *
 * `estimateCost` is an upper bound in USD; the audit records what was really
 * billed in `cost` and `costLines`. One run takes about 20–60 seconds and makes
 * at most 45 outgoing requests, so it fits in one Worker invocation.
 */
export const gbpAuditTool: Tool<GbpAuditInput, Audit> = {
  id: "gbp-audit",
  name: "GBP audit",
  description: "Score a Business Profile against competitors",
  icon: "IdentificationCard",
  status: "live",
  group: "tools",

  estimateCost: (input) => estimateUsd(input),

  async run(input, ctx) {
    const [login, ...rest] = (ctx.keys.dataforseo ?? "").split(":");
    const provider = login && rest.length ? createDataForSeoAuditProvider(login, rest.join(":")) : createMockAuditProvider(input.business);
    return runAudit(input, provider);
  },
};
