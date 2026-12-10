"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { ArrowLeft, Play, Plus, Star, Storefront, X } from "@phosphor-icons/react";
import { focusRing, SegmentedControl, Switch } from "@/components/ui/controls";
import { InfoTip } from "@/components/ui/tooltip";
import { startRun, useRuns } from "@/lib/ai-visibility/client";
import { answerCost, DEFAULT_ENGINES, ENGINE_IDS, ENGINES, estimateCost } from "@/tools/ai-visibility/engines";
import { cleanDomain } from "@/tools/ai-visibility/match";
import { DEFAULT_PROMPT_COUNT, suggestPrompts } from "@/tools/ai-visibility/prompts";
import { MAX_PROMPT_LENGTH, MAX_PROMPTS, type AiRun, type EngineId, type RunMode } from "@/tools/ai-visibility/types";
import type { Business } from "@/tools/geogrid/types";
import { BusinessPicker } from "@/components/business-picker";
import { useClientBusiness } from "@/lib/clients/store";
import { btnPrimary, DemoBadge, fmtUsd, input, Notice } from "./ui";
import { FormSkeleton } from "@/components/ui/skeleton";

const label = "flex items-center gap-0.5 text-nav font-semibold";

interface Initial {
  business: Business | null;
  domain: string;
  prompts: string[];
  engines: EngineId[];
  mode: RunMode;
}

const fromRun = (run: AiRun): Initial => ({ business: run.business, domain: run.domain ?? "", prompts: run.prompts, engines: run.engines, mode: run.mode });
const blank: Initial = { business: null, domain: "", prompts: [], engines: DEFAULT_ENGINES, mode: "live" };

/** A client's "New check": its business, with the website and prompts of its last check, or suggested prompts. */
function forBusiness(business: Business, runs: AiRun[]): Initial {
  const last = runs.find((r) => r.business.id === business.id);
  return last ? { ...fromRun(last), business } : { ...blank, business, prompts: suggestPrompts(business).slice(0, DEFAULT_PROMPT_COUNT) };
}

/**
 * `from` is a run id: "Run again" pre-fills everything from that check.
 * `business` is a client id: "New check" from a client's page starts with that business.
 */
export function Setup({ from, business }: { from?: string; business?: string }) {
  const { runs, provider, loaded, error } = useRuns();
  const client = useClientBusiness(business);
  if (error) return <Notice title="Storage isn't set up" href="/" action="Overview">{error}</Notice>;
  if (!loaded || client === undefined) return <FormSkeleton width={760} />;
  const source = from ? runs.find((r) => r.id === from) : undefined;
  return <SetupForm key={source?.id ?? client?.id ?? "new"} initial={client ? forBusiness(client, runs) : source ? fromRun(source) : blank} runs={runs} demo={provider === "mock"} />;
}

function SetupForm({ initial, runs, demo }: { initial: Initial; runs: AiRun[]; demo: boolean }) {
  const router = useRouter();
  const [business, setBusiness] = useState(initial.business);
  const [domain, setDomain] = useState(initial.domain);
  const [prompts, setPrompts] = useState(initial.prompts);
  const [draft, setDraft] = useState("");
  const [engines, setEngines] = useState(initial.engines);
  const [mode, setMode] = useState(initial.mode);
  const [starting, setStarting] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  // Businesses checked before, newest first: one click to check them again.
  const recent = useMemo(() => {
    const seen = new Map<string, Business>();
    for (const r of runs) if (!seen.has(r.business.id)) seen.set(r.business.id, r.business);
    return [...seen.values()];
  }, [runs]);

  const pick = (b: Business) => {
    setBusiness(b);
    // A business checked before keeps its website and prompts; a new one gets suggestions.
    const last = runs.find((r) => r.business.id === b.id);
    setDomain(last?.domain ?? "");
    setPrompts(last?.prompts ?? suggestPrompts(b).slice(0, DEFAULT_PROMPT_COUNT));
  };

  const ideas = useMemo(() => (business ? suggestPrompts(business).filter((p) => !prompts.includes(p)) : []), [business, prompts]);
  const clean = [...new Set(prompts.map((p) => p.trim()).filter(Boolean))];
  const full = prompts.length >= MAX_PROMPTS;
  const cost = estimateCost(clean.length, engines, mode);
  const addDraft = () => {
    const p = draft.replace(/\s+/g, " ").trim().slice(0, MAX_PROMPT_LENGTH);
    if (p && !full && !prompts.includes(p)) setPrompts([...prompts, p]);
    setDraft("");
  };
  const toggle = (e: EngineId, on: boolean) => setEngines(ENGINE_IDS.filter((id) => (id === e ? on : engines.includes(id))));

  const website = domain.trim();
  const problem = !business ? "Pick a business" : !clean.length ? "Add a prompt" : !engines.length ? "Turn on an engine" : website && !cleanDomain(website) ? "That website doesn't look right" : null;

  const run = async () => {
    if (!business || problem) return;
    setStarting(true);
    setFailure(null);
    try {
      const created = await startRun({ business, domain: cleanDomain(website) || null, prompts: clean, engines, mode });
      router.push(`/tools/ai-visibility/${created.id}`);
    } catch (e) {
      setFailure(e instanceof Error ? e.message : "Couldn't start the check.");
      setStarting(false);
    }
  };

  return (
    <div className="max-w-[760px]">
      <div className="flex items-center gap-3">
        <Link href="/tools/ai-visibility" className={`inline-flex items-center gap-2 rounded-full border border-border bg-surface px-3.5 py-[7px] text-small font-medium hover:bg-hover ${focusRing}`}>
          <ArrowLeft weight="bold" className="size-3.5" /> AI visibility
        </Link>
        {demo && <DemoBadge />}
      </div>
      <h1 className="mt-[26px] mb-5 text-[34px] font-medium tracking-[-.03em] md:text-display">New check</h1>

      <div className="overflow-hidden rounded-card border border-border bg-surface">
        <div className="space-y-8 p-5 sm:p-[26px]">
          {/* 1 · Business */}
          <section>
            <h2 className={`${label} mb-2.5`}>Business</h2>
            {business ? (
              <div className="flex items-center gap-3 rounded-inset bg-surface-2 p-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-full bg-surface">
                  <Storefront weight="fill" className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-small font-semibold">{business.name}</span>
                  <span className="block truncate text-caption text-fg-muted">{business.address}</span>
                </span>
                {business.rating != null && (
                  <span className="inline-flex shrink-0 items-center gap-1 font-mono text-caption max-sm:hidden">
                    <Star weight="fill" className="size-3 text-star" />
                    {business.rating.toFixed(1)}
                  </span>
                )}
                <button type="button" onClick={() => setBusiness(null)} className={`shrink-0 rounded-full px-3 py-1.5 text-caption font-medium hover:bg-hover ${focusRing}`}>
                  Change
                </button>
              </div>
            ) : (
              <BusinessPicker onPick={pick} demo={demo} recent={recent} autoFocus={false} />
            )}
          </section>

          {business && (
            <>
              {/* 2 · Website */}
              <section>
                <h2 className={`${label} mb-2.5`}>
                  Website
                  <InfoTip label="the website">Answers sometimes link a business without naming it, and cite its site as a source. With the website set, both count.</InfoTip>
                </h2>
                <input value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="yourbusiness.com" aria-label="Website" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} className={`${input} max-w-[340px]`} />
              </section>

              {/* 3 · Prompts */}
              <section>
                <div className="mb-2.5 flex items-center justify-between">
                  <h2 className={label}>
                    Prompts
                    <InfoTip label="prompts">Questions a customer might ask an AI. Each one is asked on every engine you turn on, word for word, so write them the way people talk.</InfoTip>
                  </h2>
                  <span className="font-mono text-caption font-medium">
                    {prompts.length}/{MAX_PROMPTS}
                  </span>
                </div>
                <ul className="space-y-1.5">
                  {prompts.map((p, i) => (
                    <li key={i} className="flex items-center gap-1.5">
                      <input value={p} maxLength={MAX_PROMPT_LENGTH} onChange={(e) => setPrompts(prompts.map((x, at) => (at === i ? e.target.value : x)))} aria-label={`Prompt ${i + 1}`} className={input} />
                      <button type="button" aria-label={`Remove prompt ${i + 1}`} onClick={() => setPrompts(prompts.filter((_, at) => at !== i))} className={`grid size-9 shrink-0 place-items-center rounded-full hover:bg-hover ${focusRing}`}>
                        <X weight="bold" className="size-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
                {!full && (
                  <form
                    className="mt-1.5 flex items-center gap-1.5"
                    onSubmit={(e) => {
                      e.preventDefault();
                      addDraft();
                    }}
                  >
                    <input value={draft} maxLength={MAX_PROMPT_LENGTH} onChange={(e) => setDraft(e.target.value)} placeholder="Add a prompt" aria-label="Add a prompt" className={input} />
                    <button type="submit" aria-label="Add prompt" disabled={!draft.trim()} className={`grid size-9 shrink-0 place-items-center rounded-full border border-border-strong hover:bg-hover disabled:opacity-40 ${focusRing}`}>
                      <Plus weight="bold" className="size-3.5" />
                    </button>
                  </form>
                )}
                {!full && ideas.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {ideas.slice(0, 5).map((p) => (
                      <button key={p} type="button" onClick={() => setPrompts([...prompts, p])} className={`inline-flex max-w-full items-center gap-1.5 rounded-full bg-chip px-3 py-1.5 text-caption font-medium hover:bg-selected ${focusRing}`}>
                        <Plus weight="bold" className="size-3 shrink-0" />
                        <span className="truncate">{p}</span>
                      </button>
                    ))}
                  </div>
                )}
              </section>

              {/* 4 · Engines */}
              <section>
                <h2 className={`${label} mb-2.5`}>
                  Engines
                  <InfoTip label="engines" width={290}>
                    ChatGPT and Gemini are read from the real apps, the same answer a signed-out visitor gets. Perplexity and Claude have no public app to read, so they are asked through their APIs with web search on, which costs more and varies with the length of the answer.
                  </InfoTip>
                </h2>
                <ul className="divide-y divide-border rounded-inset bg-surface-2 px-3.5">
                  {ENGINE_IDS.map((id) => {
                    const spec = ENGINES[id];
                    const on = engines.includes(id);
                    return (
                      <li key={id} className="flex h-[52px] items-center gap-3">
                        <span className="flex-1 text-small font-semibold">{spec.label}</span>
                        {!demo && (
                          <span className="font-mono text-caption font-medium">
                            {spec.kind === "api" && "up to "}
                            {fmtUsd(answerCost(id, mode))}
                          </span>
                        )}
                        <Switch checked={on} onChange={(v) => toggle(id, v)} label={spec.label} />
                      </li>
                    );
                  })}
                </ul>
              </section>

              {/* 5 · Speed */}
              <section className="flex items-center justify-between gap-3">
                <h2 className={label}>
                  Speed
                  <InfoTip label="speed" width={290}>
                    Now asks each engine live: answers arrive within a minute or two. Queued sends ChatGPT and Gemini prompts to DataForSEO&apos;s standard queue at about a third of the price; answers can take up to 45 minutes, and the check finishes the next time this page is open. Perplexity and Claude always answer now.
                  </InfoTip>
                </h2>
                <SegmentedControl label="Speed" value={mode} onChange={setMode} options={[{ value: "live", label: "Now" }, { value: "queued", label: "Queued" }]} />
              </section>
            </>
          )}
        </div>

        {/* ── Cost + run ── */}
        <footer className="border-t border-border px-5 pt-3 pb-3.5 sm:px-[26px]">
          <div className="flex items-center justify-between gap-4">
            <div className="flex min-w-0 items-center gap-2">
              {demo ? (
                <span className="text-stat leading-9 font-semibold tracking-[-.02em]">Free</span>
              ) : (
                <>
                  <span className="text-small font-medium whitespace-nowrap">Up to</span>
                  <span className="text-stat leading-9 font-semibold tracking-[-.02em] whitespace-nowrap tabular-nums">{fmtUsd(cost.usd)}</span>
                  <InfoTip label="cost" width={260}>
                    {clean.length} prompt{clean.length === 1 ? "" : "s"} × {engines.length} engine{engines.length === 1 ? "" : "s"} = {cost.answers} answers.
                    {cost.lines.map((l) => (
                      <span key={l.engine} className="mt-1 flex justify-between gap-3 font-mono">
                        <span>
                          {ENGINES[l.engine].label} {clean.length} × {fmtUsd(l.each)}
                        </span>
                        <span>{fmtUsd(l.usd)}</span>
                      </span>
                    ))}
                    <span className="mt-2 block">A ceiling, not a quote. What DataForSEO actually charges is recorded on the check.</span>
                  </InfoTip>
                </>
              )}
            </div>
            <button type="button" onClick={() => void run()} disabled={!!problem || starting} className={`${btnPrimary} h-11 px-5 text-nav disabled:cursor-not-allowed disabled:opacity-40`}>
              <Play weight="fill" className="size-4" /> {starting ? "Starting…" : "Run check"}
            </button>
          </div>
          <p className="mt-1 text-caption leading-[1.45] font-medium empty:hidden" aria-live="polite">
            {failure ?? (business ? problem : null)}
          </p>
        </footer>
      </div>
    </div>
  );
}
