"use client";

import { useState } from "react";
import { InfoTip } from "@/components/ui/tooltip";
import { api, btnGhost, btnQuiet, card, CardHead, input, Note, Pill, usd, type SettingsStatus } from "./parts";

function Stat({ name, tip, value, sub }: { name: string; tip: React.ReactNode; value: string; sub?: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-0.5 text-small font-medium text-fg-muted">
        {name}
        <InfoTip label={name} width={272}>
          {tip}
        </InfoTip>
      </div>
      <div className="mt-0.5 text-[34px] leading-[1.1] font-semibold tracking-[-.04em] tabular-nums sm:text-[40px]">{value}</div>
      {sub}
    </div>
  );
}

/**
 * This month's real spend, the provider balance, and the optional monthly cap.
 * `balance`: undefined while it loads, null when there is no key to ask with.
 */
export function SpendCard({ status, onStatus, balance }: { status: SettingsStatus; onStatus: (s: SettingsStatus) => void; balance: number | null | undefined }) {
  const { capUsd, monthUsd, pendingUsd, tools } = status.spend;
  const [draft, setDraft] = useState(capUsd === null ? "" : String(capUsd));
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const used = monthUsd + pendingUsd;
  const share = capUsd ? Math.min(1, used / capUsd) : 0;
  const amount = Number(draft);
  const valid = draft.trim() !== "" && Number.isFinite(amount) && amount >= 0;
  const changed = valid && amount !== capUsd;

  const save = async (next: number | null) => {
    setBusy(true);
    setNote(null);
    try {
      const s = await api<SettingsStatus>("", "PATCH", { capUsd: next });
      onStatus(s);
      setDraft(s.spend.capUsd === null ? "" : String(s.spend.capUsd));
      setNote({ ok: true, text: next === null ? "Cap removed." : `Capped at ${usd(next)} a month.` });
    } catch (e) {
      setNote({ ok: false, text: e instanceof Error ? e.message : "That didn't work." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="Spend" className={`${card} p-5`}>
      <CardHead
        title="Spend"
        tip="What DataForSEO billed for the scans, audits and lookups made here, taken from its own responses as each call returns. It covers everything: runs you start, scheduled repeats and runs an agent makes."
        right={!status.storage && <Pill tone="warn">Needs a database</Pill>}
      />

      <div className="mt-4 grid grid-cols-2 gap-4">
        <Stat
          name="This month"
          tip={`Billed since the 1st of this month (UTC).${pendingUsd > 0 ? ` Another ${usd(pendingUsd)} or so is queued and not billed yet.` : ""}`}
          value={usd(monthUsd)}
          sub={capUsd !== null && <div className="mt-1 text-small font-medium whitespace-nowrap">of {usd(capUsd)}</div>}
        />
        <Stat name="Balance" tip="What is left on the DataForSEO account, read live from DataForSEO. Top it up at app.dataforseo.com." value={balance == null ? "–" : usd(balance)} />
      </div>

      {capUsd !== null && (
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-track" role="progressbar" aria-label="Share of the monthly cap used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)}>
          <div className={`h-full rounded-full ${share >= 1 ? "bg-bad" : share >= 0.8 ? "bg-accent" : "bg-fg"}`} style={{ width: `${Math.max(share * 100, used > 0 ? 2 : 0)}%` }} />
        </div>
      )}

      {tools.length > 0 && (
        <ul className="mt-4 space-y-1.5">
          {tools.map((t) => (
            <li key={t.tool} className="flex items-baseline justify-between gap-3 text-small font-medium">
              <span className="min-w-0 truncate">
                {t.name}
                {t.tool !== "lookup" && <span className="ml-2 font-mono text-caption">{t.runs}</span>}
              </span>
              <span className="font-mono">{usd(t.usd)}</span>
            </li>
          ))}
        </ul>
      )}

      <form
        className="mt-4 flex flex-wrap items-center gap-2 border-t border-border pt-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (changed && !busy) void save(+amount.toFixed(2));
        }}
      >
        <div className="flex items-center gap-0.5 text-small font-medium">
          Monthly cap
          <InfoTip label="the monthly cap" width={288}>
            The most to spend in a calendar month. Once a run would take the month past it, the run is refused with a clear message: scans and audits you start, scheduled repeats (the skipped run is recorded as failed) and anything an agent asks for. Calls already on their way still finish. It resets on the 1st (UTC). Leave it empty for no cap.
          </InfoTip>
        </div>
        <div className="ml-auto flex items-center gap-2">
          {capUsd !== null && (
            <button type="button" disabled={busy} onClick={() => void save(null)} className={btnQuiet}>
              Remove
            </button>
          )}
          <label className="relative block w-[112px]">
            <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center font-mono text-small">$</span>
            <input inputMode="decimal" aria-label="Monthly cap in dollars" placeholder="No cap" disabled={!status.storage} value={draft} onChange={(e) => setDraft(e.target.value.replace(/[^\d.]/g, ""))} className={`${input} pl-6 font-mono`} />
          </label>
          <button type="submit" disabled={!changed || busy || !status.storage} className={btnGhost}>
            {busy ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
      <div className="mt-2 empty:hidden">{note && <Note ok={note.ok}>{note.text}</Note>}</div>
    </section>
  );
}
