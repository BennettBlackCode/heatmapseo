import { refOf, sameListing, type BusinessRef } from "../gbp-audit/types";
import type { Business, ProviderId } from "../geogrid/types";
import { estimateUsd } from "./cost";
import { clampDepth, DEFAULT_DEPTH, MAX_COMPETITORS, type Contender, type ReviewRun, type ReviewsInput } from "./types";

const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);
const finite = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

function refFrom(v: unknown): BusinessRef | null {
  const r = v as Partial<BusinessRef> | null;
  const name = text(r?.name, 300);
  if (!name) return null;
  return { name, placeId: text(r?.placeId, 200), cid: text(r?.cid, 40), lat: finite(r?.lat), lng: finite(r?.lng), address: text(r?.address, 300), rating: finite(r?.rating), reviews: finite(r?.reviews) };
}

/** Untrusted input (a request body, an agent's arguments) → a clean ReviewsInput. Throws with a message for the caller. */
export function normalizeInput(body: unknown): Required<Omit<ReviewsInput, "sourceKeyword">> & { sourceKeyword?: string } {
  const b = body as Partial<ReviewsInput> | null;
  const raw = b?.business as Partial<Business> | undefined;
  const name = text(raw?.name, 300);
  const id = text(raw?.id, 300);
  const lat = finite(raw?.lat);
  const lng = finite(raw?.lng);
  if (!raw || !name || !id) throw new Error("business is required");
  if (lat === undefined || lng === undefined || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw new Error("business needs a valid lat and lng");
  const business: Business = { id, name, address: text(raw.address, 300) ?? "", lat, lng, rating: finite(raw.rating), reviews: finite(raw.reviews), category: text(raw.category, 120), placeId: text(raw.placeId, 200), cid: text(raw.cid, 40) };
  const self: BusinessRef = refOf(business);
  const competitors: BusinessRef[] = [];
  for (const c of Array.isArray(b?.competitors) ? b.competitors.map(refFrom) : []) {
    if (c && !sameListing(c, self) && !competitors.some((x) => sameListing(x, c))) competitors.push(c);
  }
  if (!competitors.length) throw new Error("Pick at least one competitor");
  return {
    business,
    competitors: competitors.slice(0, MAX_COMPETITORS),
    depth: clampDepth(b?.depth ?? DEFAULT_DEPTH),
    priority: b?.priority === "standard" ? "standard" : "fast",
    competitorSource: b?.competitorSource === "scan" || b?.competitorSource === "nearby" ? b.competitorSource : "given",
    sourceKeyword: text(b?.sourceKeyword, 200),
  };
}

/** The most a run of this input can cost. */
export const estimateRun = (input: Pick<ReviewsInput, "business" | "competitors" | "depth" | "priority">) =>
  estimateUsd({ depth: input.depth, priority: input.priority, items: [{ name: input.business.name, reviews: input.business.reviews }, ...input.competitors.map((c) => ({ name: c.name, reviews: c.reviews }))] });

export const newRunId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 10);

export function newRun(id: string, input: ReturnType<typeof normalizeInput>, provider: ProviderId, at = new Date().toISOString()): ReviewRun {
  const contender = (ref: BusinessRef, you: boolean): Contender => ({ ref, you, status: "pending", name: ref.name, rating: ref.rating ?? null, total: ref.reviews ?? null });
  return {
    id,
    createdAt: at,
    provider,
    business: input.business,
    depth: input.depth,
    priority: input.priority,
    competitorSource: input.competitorSource,
    sourceKeyword: input.sourceKeyword,
    status: "running",
    contenders: [contender({ ...refOf(input.business), rating: input.business.rating, reviews: input.business.reviews }, true), ...input.competitors.map((c) => contender(c, false))],
    estimate: provider === "mock" ? 0 : estimateRun(input),
    cost: 0,
    notes: [],
  };
}

/** The input that runs the same comparison again: same business, same competitors. */
export const againOf = (run: ReviewRun): ReviewsInput => ({
  business: run.business,
  competitors: run.contenders.filter((c) => !c.you).map((c) => ({ ...c.ref, rating: c.rating ?? c.ref.rating, reviews: c.total ?? c.ref.reviews })),
  depth: run.depth,
  priority: run.priority,
  competitorSource: run.competitorSource,
  sourceKeyword: run.sourceKeyword,
});
