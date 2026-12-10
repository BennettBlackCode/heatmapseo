"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowClockwise, ArrowLeft, ArrowSquareOut, BracketsCurly, Check, CircleNotch, DotsThree, Hourglass, Minus, Table, Trash, Warning, X } from "@phosphor-icons/react";
import { focusRing } from "@/components/ui/controls";
import { Popover } from "@/components/ui/popover";
import { InfoTip, Tooltip } from "@/components/ui/tooltip";
import { deleteRun, useRun, useRuns, type RunDetail } from "@/lib/ai-visibility/client";
import { download, fileSlug, runCsv, runJson } from "@/lib/ai-visibility/export";
import { geoOf, selfMentions, type AnswerAnalysis } from "@/tools/ai-visibility/analyze";
import { ENGINES } from "@/tools/ai-visibility/engines";
import { cleanDomain, nameMatcher } from "@/tools/ai-visibility/match";
import type { AiAnswer, AiRun } from "@/tools/ai-visibility/types";
import { Answer } from "./markdown";
import { ScoreDelta } from "./run-list";
import { Bar, btnPrimary, DemoBadge, fmtDate, fmtDateYear, fmtTime, fmtUsd, historyOf, Notice, pct } from "./ui";
import { ReportSkeleton } from "@/components/ui/skeleton";

const card = "rounded-card border border-border bg-surface p-5 sm:p-[22px]";
const cardTitle = "flex items-center gap-0.5 text-title font-semibold";
const menuItem = `flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-left text-small font-medium transition-colors hover:bg-hover ${focusRing}`;
const TOP = 8;

export function RunView({ id }: { id: string }) {
  const { detail, error, gone, retry } = useRun(id);
  const { runs } = useRuns();
  if (gone) return <Notice title="Check not found">It may have been deleted.</Notice>;
  if (!detail) return error ? <Notice title="Couldn't load this check">{error}</Notice> : <ReportSkeleton />;
  return <RunScreen detail={detail} runs={runs} error={error} retry={retry} />;
}

function RunScreen({ detail, runs, error, retry }: { detail: RunDetail; runs: AiRun[]; error: string | null; retry: () => Promise<void> }) {
  const { run, answers, report } = detail;
  const router = useRouter();
  const [open, setOpen] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [retrying, setRetrying] = useState(false);

  const history = useMemo(() => {
    const list = historyOf(runs, run);
    return list.some((r) => r.id === run.id) ? list : [...list, run];
  }, [runs, run]);
  const at = history.findIndex((r) => r.id === run.id);
  const before = at > 0 ? history[at - 1] : null;

  const m = report.metrics;
  const running = run.status === "running";
  const demo = run.provider === "mock";
  const selected = open === null ? null : (answers.find((a) => a.i === open) ?? null);

  const remove = async () => {
    await deleteRun(run.id);
    router.push("/tools/ai-visibility");
  };

  return (
    <>
      <div className="flex items-center gap-2.5">
        <Link href="/tools/ai-visibility" aria-label="AI visibility" className={`inline-flex items-center gap-2 rounded-full border border-border bg-surface px-3.5 py-[7px] text-small font-medium hover:bg-hover ${focusRing}`}>
          <ArrowLeft weight="bold" className="size-3.5" /> <span className="max-sm:sr-only">AI visibility</span>
        </Link>
        {demo && <DemoBadge />}
        <div className="flex-1" />
        <Link href={`/tools/ai-visibility/new?from=${run.id}`} className={btnPrimary}>
          <ArrowClockwise weight="bold" className="size-4" /> Run again
        </Link>
        <Popover
          align="end"
          panelClassName="w-[220px] p-1.5"
          trigger={(props) => (
            <button type="button" {...props} aria-label="More" className={`grid size-9 shrink-0 place-items-center rounded-full border border-border-strong bg-surface hover:bg-hover ${focusRing}`}>
              <DotsThree weight="bold" className="size-4" />
            </button>
          )}
        >
          {(close) => (
            <>
              <button type="button" className={menuItem} onClick={() => (download(`${fileSlug(detail)}.csv`, runCsv(detail)), close())}>
                <Table weight="bold" className="size-4" /> Export CSV
              </button>
              <button type="button" className={menuItem} onClick={() => (download(`${fileSlug(detail)}.json`, runJson(detail)), close())}>
                <BracketsCurly weight="bold" className="size-4" /> Export JSON
              </button>
              <button type="button" className={`${menuItem} text-bad`} onClick={() => (confirmDelete ? void remove() : setConfirmDelete(true))}>
                <Trash weight="bold" className="size-4" /> {confirmDelete ? "Click again to delete" : "Delete"}
              </button>
            </>
          )}
        </Popover>
      </div>

      <h1 className="mt-[26px] text-[28px] leading-[1.15] font-semibold tracking-[-.03em] md:text-[34px]">{run.business.name}</h1>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-small font-medium">
        {run.area && <span>{run.area}</span>}
        <span>
          {fmtDateYear(run.createdAt)}, {fmtTime(run.createdAt)}
        </span>
        {!demo && run.cost > 0 && (
          <span className="inline-flex items-center gap-0.5 font-mono">
            {fmtUsd(run.cost)}
            <InfoTip label="cost">What DataForSEO charged for this check. The estimate before it ran was up to {fmtUsd(run.estimate)}.</InfoTip>
          </span>
        )}
        {!running && m.failed > 0 && (
          <span className="inline-flex items-center gap-1.5">
            <span className="rounded-full bg-bad-soft px-2.5 py-0.5 text-caption text-bad">{m.failed} failed</span>
            <Tooltip width={220} content="Ask the failed answers again. DataForSEO bills them again." className="inline-flex">
              <button
                type="button"
                disabled={retrying}
                onClick={() => {
                  setRetrying(true);
                  void retry().finally(() => setRetrying(false));
                }}
                className={`rounded-full px-2 py-0.5 text-caption font-medium underline decoration-border-strong underline-offset-2 hover:decoration-fg disabled:opacity-50 ${focusRing}`}
              >
                Retry
              </button>
            </Tooltip>
          </span>
        )}
      </div>
      {running && <RunProgress run={run} answers={answers} />}
      {error && <p role="alert" className="mt-3 inline-block rounded-full bg-bad-soft px-3 py-1 text-caption font-medium text-bad">{error}</p>}

      {history.length > 1 && <HistoryStrip history={history} current={run} live={m.score} />}

      <div className="mt-[22px] grid gap-[18px] lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <section className={card}>
          <h2 className={cardTitle}>
            Visibility
            <InfoTip label="visibility">
              The share of answers that name the business. {m.mentioned} of {m.answered} did.
            </InfoTip>
          </h2>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="font-mono text-metric font-semibold">{pct(m.score)}</span>
            {before && !running && (
              <Tooltip focusable width={200} content={`Compared with the check on ${fmtDate(before.createdAt)} (${pct(before.metrics?.score)}).`}>
                <ScoreDelta now={m.score} before={before.metrics?.score} />
              </Tooltip>
            )}
          </div>

          <dl className="mt-5 grid grid-cols-3 gap-2">
            <Tile name="Mentions" value={`${m.mentioned}/${m.answered}`} />
            <Tile name="Avg position" value={m.avgPosition === null ? "–" : m.avgPosition.toFixed(1)} tip="Where the business comes among the businesses an answer names. 1 means it is named first." />
            <Tile name="Site cited" value={`${report.cited}`} tip={run.domain ? `Answers that list ${run.domain} among their sources.` : "Answers that list the business's own website among their sources. Add the website to the next check to count them."} />
          </dl>

          <dl className="mt-5 grid gap-2.5">
            {m.byEngine.map((e) => (
              <div key={e.engine} className="flex items-center gap-3 text-small font-medium">
                <dt className="w-[84px] shrink-0">{ENGINES[e.engine].label}</dt>
                <Bar value={e.answered ? e.mentioned / e.answered : 0} you className="min-w-0 flex-1" />
                <dd className="w-10 shrink-0 text-right font-mono">
                  {e.mentioned}/{e.answered}
                </dd>
              </div>
            ))}
          </dl>
        </section>

        <ShareOfVoice detail={detail} />
      </div>

      <div className="mt-[18px] grid gap-[18px] lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <Prompts detail={detail} onOpen={setOpen} />
        <Sources detail={detail} />
      </div>

      {selected && <AnswerPanel run={run} answer={selected} info={report.answers[selected.i]} onClose={() => setOpen(null)} />}
    </>
  );
}

const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** Live status while a check runs: overall bar, elapsed time, and where each engine is. */
function RunProgress({ run, answers }: { run: AiRun; answers: AiAnswer[] }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    const was = document.title;
    document.title = `(${run.done}/${run.total}) ${was.replace(/^\(\d+\/\d+\) /, "")}`;
    return () => void (document.title = was.replace(/^\(\d+\/\d+\) /, ""));
  }, [run.done, run.total]);

  const engines = run.engines.map((engine) => {
    const mine = run.prompts.map((_, p) => answers.find((a) => a.prompt === p && a.engine === engine)?.status ?? "pending");
    const done = mine.filter((st) => st === "done" || st === "failed").length;
    const state = done === mine.length ? "done" : mine.some((st) => st === "pending" || st === "running") ? "asking" : "queued";
    return { engine, done, total: mine.length, state };
  });
  const asking = engines.filter((e) => e.state === "asking").map((e) => ENGINES[e.engine].label);
  const queued = engines.some((e) => e.state === "queued");
  const share = run.total ? run.done / run.total : 0;

  return (
    <section role="status" aria-label="Check progress" className={`${card} mt-[22px] border-accent/30`}>
      <div className="flex items-center gap-3">
        <span className="relative grid size-9 shrink-0 place-items-center rounded-full bg-accent-soft text-accent">
          <CircleNotch weight="bold" className="size-4 animate-spin motion-reduce:animate-none" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-0.5 text-nav font-semibold">
            {asking.length ? `Asking ${asking.join(", ")}` : queued ? "Waiting on queued answers" : "Finishing up"}
            {queued && <InfoTip label="queued">Queued answers can take up to 45 minutes. You can leave this page; the check picks up where it stopped when you come back.</InfoTip>}
          </div>
          <div className="font-mono text-caption font-medium">
            {run.done} of {run.total} answers · {clock(now - new Date(run.createdAt).getTime())}
          </div>
        </div>
        <span className="font-mono text-title font-semibold">{Math.round(share * 100)}%</span>
      </div>
      <div className="mt-4 h-2 overflow-hidden rounded-full bg-chip">
        <div className="run-bar h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${Math.max(4, share * 100)}%` }} />
      </div>
      <ul className="mt-4 flex flex-wrap gap-2">
        {engines.map((e) => (
          <li key={e.engine} className={`inline-flex h-8 items-center gap-2 rounded-full px-3 text-caption font-semibold ${e.state === "done" ? "bg-good-soft text-good" : "bg-chip"}`}>
            {e.state === "done" ? <Check weight="bold" className="size-3.5" /> : e.state === "queued" ? <Hourglass weight="bold" className="size-3.5" /> : <CircleNotch weight="bold" className="size-3.5 animate-spin motion-reduce:animate-none" />}
            {ENGINES[e.engine].label}
            <span className="font-mono font-medium">
              {e.done}/{e.total}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Tile({ name, value, tip }: { name: string; value: string; tip?: string }) {
  return (
    <div className="min-w-0 rounded-inset bg-surface-2 px-3 pt-2.5 pb-3">
      <dt className="flex items-center gap-0.5 text-caption font-medium whitespace-nowrap">
        {name}
        {tip && <InfoTip label={name}>{tip}</InfoTip>}
      </dt>
      <dd className="mt-1 font-mono text-[22px] leading-7 font-semibold tracking-[-.02em]">{value}</dd>
    </div>
  );
}

/** Every check of this business, oldest to newest, one click each. */
function HistoryStrip({ history, current, live }: { history: AiRun[]; current: AiRun; live: number | null }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[aria-current="page"]')?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [current.id]);
  const days = new Map<string, number>();
  for (const r of history) days.set(fmtDate(r.createdAt), (days.get(fmtDate(r.createdAt)) ?? 0) + 1);
  return (
    <nav ref={ref} aria-label="Check history" className="scroll-none -mx-4 mt-4 flex gap-1 overflow-x-auto px-4 md:mx-0 md:px-0">
      {history.map((r) => {
        const on = r.id === current.id;
        const day = fmtDate(r.createdAt);
        return (
          <Link
            key={r.id}
            href={`/tools/ai-visibility/${r.id}`}
            aria-current={on ? "page" : undefined}
            className={`flex h-12 shrink-0 flex-col items-center justify-center gap-1 rounded-[10px] px-3 transition-colors ${focusRing} ${on ? "bg-inverse text-inverse-fg" : "bg-chip hover:bg-selected"}`}
          >
            <span className="text-caption leading-none font-semibold whitespace-nowrap">
              {day}
              {(days.get(day) ?? 0) > 1 && <span className="font-mono font-normal"> {fmtTime(r.createdAt)}</span>}
            </span>
            <span className="font-mono text-micro leading-none">{pct(on ? live : r.metrics?.score)}</span>
          </Link>
        );
      })}
    </nav>
  );
}

function ShowAll({ total, open, onToggle }: { total: number; open: boolean; onToggle: () => void }) {
  if (total <= TOP) return null;
  return (
    <button type="button" onClick={onToggle} className={`mt-3 rounded-full px-2 py-1 text-caption font-medium underline decoration-border-strong underline-offset-2 hover:decoration-fg ${focusRing}`}>
      {open ? "Show fewer" : `Show all ${total}`}
    </button>
  );
}

function ShareOfVoice({ detail }: { detail: RunDetail }) {
  const [all, setAll] = useState(false);
  const rows = detail.report.competitors;
  const max = Math.max(1, ...rows.map((r) => r.mentions));
  const yours = rows.findIndex((r) => r.you);
  // The business always stays in view, even when it ranks below the fold.
  const shown = all ? rows.map((r, i) => ({ r, i })) : rows.map((r, i) => ({ r, i })).filter(({ i }) => i < TOP || i === yours);
  return (
    <section className={card}>
      <h2 className={cardTitle}>
        Share of voice
        <InfoTip label="share of voice" width={270}>
          Every business the answers name, ranked by how many answers name it. The percentage is its mentions out of all business mentions in this check. Names are read from the answer text, so an unusual one can be missed.
        </InfoTip>
      </h2>
      {rows.length <= 1 && !rows[0]?.mentions ? (
        <p className="mt-4 text-small font-medium">{detail.run.status === "running" ? "Waiting for answers" : "No businesses were named"}</p>
      ) : (
        <ol className="mt-3.5 grid gap-1">
          {shown.map(({ r, i }) => (
            <li key={r.name} className={`grid grid-cols-[22px_minmax(0,1fr)_44px] items-center gap-x-2.5 rounded-[10px] px-2 py-1.5 sm:grid-cols-[22px_minmax(0,1fr)_minmax(60px,120px)_44px_28px] ${r.you ? "bg-accent-soft" : ""}`}>
              <span className="font-mono text-caption font-medium">{i + 1}</span>
              <span className="flex min-w-0 items-center gap-1.5">
                <span className={`truncate text-small ${r.you ? "font-semibold" : "font-medium"}`}>{r.name}</span>
                {r.you && <span className="shrink-0 rounded-full bg-accent px-1.5 text-micro font-semibold text-accent-fg">You</span>}
              </span>
              <Bar value={r.mentions / max} you={r.you} className="max-sm:hidden" />
              <span className="text-right font-mono text-small font-semibold">{pct(r.share)}</span>
              <Tooltip focusable width={210} className="flex justify-end font-mono text-caption font-medium max-sm:hidden" content={`Named in ${r.mentions} of ${detail.report.metrics.answered} answers${r.engines.length ? `: ${r.engines.map((e) => ENGINES[e].label).join(", ")}` : ""}.${r.avgPosition ? ` Average position ${r.avgPosition.toFixed(1)}.` : ""}`}>
                {r.mentions}
              </Tooltip>
            </li>
          ))}
        </ol>
      )}
      <ShowAll total={rows.length} open={all} onToggle={() => setAll(!all)} />
    </section>
  );
}

function Sources({ detail }: { detail: RunDetail }) {
  const [all, setAll] = useState(false);
  const rows = detail.report.sources;
  const max = Math.max(1, ...rows.map((r) => r.answers));
  return (
    <section className={card}>
      <h2 className={cardTitle}>
        Top sources
        <InfoTip label="top sources" width={270}>
          The sites these answers cite, by how many answers cite each. The engines build their recommendations from these pages, so a listing or review on the ones at the top is the most direct way into the answers.
        </InfoTip>
      </h2>
      {!rows.length ? (
        <p className="mt-4 text-small font-medium">{detail.run.status === "running" ? "Waiting for answers" : "No sources were cited"}</p>
      ) : (
        <ol className="mt-3.5 grid gap-1">
          {(all ? rows : rows.slice(0, TOP)).map((r) => (
            <li key={r.domain} className={`grid grid-cols-[minmax(0,1fr)_minmax(40px,80px)_24px] items-center gap-x-2.5 rounded-[10px] px-2 py-1.5 ${r.own ? "bg-accent-soft" : ""}`}>
              <span className="flex min-w-0 items-center gap-1.5">
                <a href={r.pages[0]?.url ?? `https://${r.domain}`} target="_blank" rel="noreferrer noopener nofollow" title={r.pages[0]?.title} className={`inline-flex min-w-0 items-center gap-1 rounded text-small font-medium hover:underline ${focusRing}`}>
                  <span className="truncate">{r.domain}</span>
                  <ArrowSquareOut weight="bold" className="size-3 shrink-0 text-icon" />
                </a>
                {r.own && <span className="shrink-0 rounded-full bg-accent px-1.5 text-micro font-semibold text-accent-fg">You</span>}
              </span>
              <Bar value={r.answers / max} you={r.own} />
              <Tooltip focusable width={200} className="flex justify-end font-mono text-small font-semibold" content={`Cited in ${r.answers} answer${r.answers === 1 ? "" : "s"}: ${r.engines.map((e) => ENGINES[e].label).join(", ")}.`}>
                {r.answers}
              </Tooltip>
            </li>
          ))}
        </ol>
      )}
      <ShowAll total={rows.length} open={all} onToggle={() => setAll(!all)} />
    </section>
  );
}

/** One prompt × engine result, small enough for a grid. */
function Cell({ answer, info, onOpen }: { answer: AiAnswer; info?: AnswerAnalysis; onOpen: () => void }) {
  const engine = ENGINES[answer.engine].label;
  const base = "inline-flex h-8 min-w-[52px] items-center justify-center gap-1.5 rounded-full px-2.5 font-mono text-caption font-semibold md:w-full";
  const name = <span className="font-sans font-medium md:hidden">{engine}</span>;
  if (answer.status === "pending" || answer.status === "running")
    return (
      <span className={`${base} bg-chip`} aria-label={`${engine}: asking`}>
        {name}
        <span className="size-1.5 animate-pulse rounded-full bg-fg" />
      </span>
    );
  if (answer.status === "queued")
    return (
      <span className={`${base} bg-chip`} aria-label={`${engine}: queued`}>
        {name}
        <Hourglass weight="bold" className="size-3.5" />
      </span>
    );
  if (answer.status === "failed")
    return (
      <Tooltip width={220} content={answer.error ?? "This answer failed."} className="inline-flex md:w-full">
        <span tabIndex={0} className={`${base} bg-bad-soft text-bad ${focusRing}`} aria-label={`${engine}: failed`}>
          {name}
          <Warning weight="bold" className="size-3.5" />
        </span>
      </Tooltip>
    );
  const hit = info?.mentioned;
  return (
    <button type="button" onClick={onOpen} aria-label={`${engine}: ${hit ? (info?.position ? `named, position ${info.position}` : "named") : "not named"}. Open the answer.`} className={`${base} transition-colors ${focusRing} ${hit ? "bg-good-soft text-good hover:brightness-95" : "bg-chip hover:bg-selected"}`}>
      {name}
      {hit ? info?.position ? `#${info.position}` : <Check weight="bold" className="size-3.5" /> : <Minus weight="bold" className="size-3.5" />}
    </button>
  );
}

function Prompts({ detail, onOpen }: { detail: RunDetail; onOpen: (i: number) => void }) {
  const { run, answers, report } = detail;
  const cols = { gridTemplateColumns: `minmax(0,1fr) repeat(${run.engines.length}, 84px)` };
  return (
    <section className={card}>
      <h2 className={cardTitle}>
        Prompts
        <InfoTip label="prompts" width={260}>
          Each prompt on each engine. A number is the business&apos;s position among the businesses that answer names; a dash means it wasn&apos;t named. Open any result to read the answer.
        </InfoTip>
      </h2>
      <div className="mt-3.5 hidden items-center gap-x-2 px-2 pb-1.5 text-caption font-semibold md:grid" style={cols} aria-hidden>
        <span />
        {run.engines.map((e) => (
          <span key={e} className="text-center">
            {ENGINES[e].label}
          </span>
        ))}
      </div>
      <ul className="max-md:mt-3 max-md:divide-y max-md:divide-border">
        {run.prompts.map((prompt, p) => (
          <li key={p} className="items-center gap-x-2 rounded-[10px] py-3 md:grid md:px-2 md:py-1.5 md:hover:bg-surface-2" style={cols}>
            <p className="text-small leading-[1.4] font-medium">{prompt}</p>
            <div className="mt-2 flex flex-wrap gap-1.5 md:contents">
              {run.engines.map((engine, e) => {
                const a = answers.find((x) => x.i === p * run.engines.length + e) ?? { i: -1, prompt: p, engine, status: "pending" as const };
                return <Cell key={engine} answer={a} info={report.answers[a.i]} onOpen={() => onOpen(a.i)} />;
              })}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The raw answer, with the business highlighted, who else it named, and what it cited. */
function AnswerPanel({ run, answer, info, onClose }: { run: AiRun; answer: AiAnswer; info?: AnswerAnalysis; onClose: () => void }) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    panel.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const find = useMemo(() => {
    const self = nameMatcher(run.business.name, geoOf(run.area));
    const domain = cleanDomain(run.domain);
    return (text: string) => selfMentions(text, self, domain);
  }, [run.business.name, run.area, run.domain]);

  const sources = answer.sources ?? [];
  const chip = "inline-flex h-7 items-center rounded-full px-2.5 text-caption font-semibold whitespace-nowrap";
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-end bg-scrim lg:items-stretch" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={panel} role="dialog" aria-modal="true" aria-labelledby="answer-title" className="gg-fade-up flex max-h-[90dvh] w-full flex-col rounded-t-card border border-border bg-surface shadow-float lg:max-h-none lg:w-[560px] lg:rounded-none lg:border-y-0 lg:border-r-0">
        <header className="flex items-start gap-3 border-b border-border p-5">
          <div className="min-w-0 flex-1">
            <div className="text-caption font-semibold">
              {ENGINES[answer.engine].label}
              {answer.model && <span className="font-mono font-medium"> · {answer.model}</span>}
            </div>
            <h2 id="answer-title" className="mt-1 text-title leading-[1.3] font-semibold">
              {run.prompts[answer.prompt]}
            </h2>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {info?.mentioned ? (
                <span className={`${chip} bg-good-soft text-good`}>{info.position ? `Named #${info.position} of ${info.named}` : "Named"}</span>
              ) : (
                <span className={`${chip} bg-chip`}>Not named</span>
              )}
              {info?.cited && <span className={`${chip} bg-good-soft text-good`}>Site cited</span>}
            </div>
          </div>
          <button type="button" data-autofocus aria-label="Close" onClick={onClose} className={`-mt-1 -mr-1 grid size-8 shrink-0 place-items-center rounded-full hover:bg-hover ${focusRing}`}>
            <X weight="bold" className="size-3.5" />
          </button>
        </header>

        <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto p-5">
          <Answer markdown={answer.markdown ?? ""} find={find} />

          {!!info?.competitors.length && (
            <>
              <h3 className="mt-7 text-nav font-semibold">Also named</h3>
              <ol className="mt-2 flex flex-wrap gap-1.5">
                {info.competitors.map((name) => (
                  <li key={name} className="rounded-full bg-chip px-2.5 py-1 text-caption font-medium">
                    {name}
                  </li>
                ))}
              </ol>
            </>
          )}

          {sources.length > 0 && (
            <>
              <h3 className="mt-7 text-nav font-semibold">Sources</h3>
              <ol className="mt-2 grid gap-0.5">
                {sources.map((s) => (
                  <li key={s.url}>
                    <a href={s.url} target="_blank" rel="noreferrer noopener nofollow" className={`-mx-2 flex items-baseline gap-2.5 rounded-[10px] px-2 py-1.5 hover:bg-hover ${focusRing}`}>
                      <span className="shrink-0 font-mono text-caption font-medium">{s.domain}</span>
                      <span className="truncate text-small">{s.title}</span>
                    </a>
                  </li>
                ))}
              </ol>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
