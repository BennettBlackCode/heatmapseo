"use client";

import { useState } from "react";
import { Switch } from "@/components/ui/controls";
import { InfoTip, Tooltip } from "@/components/ui/tooltip";
import type { KeyStatus } from "@/lib/server/app-settings";
import { can } from "@/lib/server/entitlements";
import { useWorkspace } from "@/components/account/workspace";
import { api, btnDanger, btnGhost, btnPrimary, btnQuiet, card, CardHead, input, Note, Pill, usd, type SettingsStatus } from "./parts";


/** Why keys can't be saved from this page, as a chip. Null when they can. */
function SaveBlocker({ status }: { status: SettingsStatus }) {
  if (status.storage && status.secret) return null;
  return (
    <span className="inline-flex items-center gap-0.5">
      <Pill tone="warn">Saving is unavailable</Pill>
      <InfoTip label="saving keys here" width={280}>
        Keys are encrypted before they are stored, and the server can&apos;t do that right now. Try again later, or contact support if it keeps happening.
      </InfoTip>
    </span>
  );
}

interface Field {
  name: "login" | "password" | "key";
  placeholder: string;
  secret?: boolean;
}

interface KeyCardProps {
  provider: "dataforseo" | "places";
  title: string;
  tip: React.ReactNode;
  fields: Field[];
  /** What the state chip says when no key is set. */
  idle: string;
  state: KeyStatus;
  status: SettingsStatus;
  onStatus: (s: SettingsStatus) => void;
  onBalance?: (usd: number) => void;
  children?: React.ReactNode;
}

/** One provider key: its state, a test, and a form to save, replace or remove it. The key itself never comes back from the server. */
function KeyCard({ provider, title, tip, fields, idle, state, status, onStatus, onBalance, children }: KeyCardProps) {
  const [editing, setEditing] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<"test" | "save" | "remove" | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const typed = fields.every((f) => values[f.name]?.trim());
  const canSave = status.storage && status.secret;
  const showForm = !state.source || editing;
  const works = (balanceUsd?: number) => (balanceUsd === undefined ? "Works." : `Works. Balance ${usd(balanceUsd)}.`);

  const run = async (what: "test" | "save" | "remove") => {
    setBusy(what);
    setNote(null);
    try {
      if (what === "test") {
        const res = await api<{ ok: boolean; balanceUsd?: number; error?: string }>(`/keys/${provider}`, "POST", showForm ? values : {});
        if (res.ok && res.balanceUsd !== undefined && !showForm) onBalance?.(res.balanceUsd);
        setNote({ ok: res.ok, text: res.ok ? works(res.balanceUsd) : (res.error ?? "That key didn't work.") });
      } else if (what === "save") {
        const res = await api<{ balanceUsd?: number; status: SettingsStatus }>(`/keys/${provider}`, "PUT", values);
        onStatus(res.status);
        if (res.balanceUsd !== undefined) onBalance?.(res.balanceUsd);
        setValues({});
        setEditing(false);
        setNote({ ok: true, text: `Saved. ${works(res.balanceUsd)}` });
      } else {
        onStatus((await api<{ status: SettingsStatus }>(`/keys/${provider}`, "DELETE")).status);
        setNote({ ok: true, text: "Removed." });
      }
    } catch (e) {
      setNote({ ok: false, text: e instanceof Error ? e.message : "That didn't work." });
    } finally {
      setBusy(null);
    }
  };

  return (
    <section aria-label={title} className={`${card} p-5`}>
      <CardHead title={title} tip={tip} right={state.source ? <Pill tone="good">Connected</Pill> : state.unreadable ? <Pill tone="warn">Locked</Pill> : <Pill tone="plain">{idle}</Pill>} />

      {state.source && !editing ? (
        <div className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-3">
          {state.mask && <span className="min-w-0 truncate font-code text-small font-medium">{state.mask}</span>}
          {state.source === "platform" ? (
            <Tooltip
              focusable
              width={240}
              content={
                status.plan === "selfhost"
                  ? "This install's own key, set by whoever runs it. Save your own and this workspace's scans run on it instead, billed to you by DataForSEO."
                  : can(status.plan, "own-keys")
                    ? "HeatmapSEO's own key: your plan's included scans run on it first each month. Save your own and scans keep going on it after that, unlimited, billed to you by DataForSEO at cost."
                    : "HeatmapSEO's own key, included with your plan. Pro can use its own key for unlimited scans."
              }
            >
              <span className="inline-flex h-6 items-center rounded-full bg-chip px-2 text-caption font-medium">Included</span>
            </Tooltip>
          ) : (
            <Tooltip focusable width={240} content="Saved from this page, encrypted in the database. It is never sent back to the browser.">
              <span className="inline-flex h-6 items-center rounded-full bg-chip px-2 text-caption font-medium">Saved</span>
            </Tooltip>
          )}
          <div className="ml-auto flex items-center gap-1">
            {state.source === "platform" && can(status.plan, "own-keys") && (
              <button type="button" disabled={!!busy} onClick={() => (setEditing(true), setNote(null))} className={btnQuiet}>
                Use your own
              </button>
            )}
            {state.source === "saved" && (
              <>
                <button type="button" disabled={!!busy} onClick={() => (setEditing(true), setNote(null))} className={btnQuiet}>
                  Replace
                </button>
                <button type="button" disabled={!!busy} onClick={() => void run("remove")} className={btnDanger}>
                  {busy === "remove" ? "Removing…" : "Remove"}
                </button>
              </>
            )}
            {state.source === "saved" && (
              <button type="button" disabled={!!busy} onClick={() => void run("test")} className={`${btnGhost} ml-1`}>
                {busy === "test" ? "Testing…" : "Test"}
              </button>
            )}
          </div>
        </div>
      ) : (
        <form
          className="mt-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (typed && canSave && !busy) void run("save");
          }}
        >
          <div className={`grid gap-2 ${fields.length > 1 ? "sm:grid-cols-2" : ""}`}>
            {fields.map((f) => (
              <input
                key={f.name}
                type={f.secret ? "password" : "text"}
                aria-label={`${title} ${f.placeholder.toLowerCase()}`}
                placeholder={f.placeholder}
                autoComplete="off"
                spellCheck={false}
                data-1p-ignore
                value={values[f.name] ?? ""}
                onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))}
                className={`${input} font-code`}
              />
            ))}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <SaveBlocker status={status} />
            {state.unreadable && !state.source && (
              <span className="inline-flex items-center gap-0.5">
                <Pill tone="warn">Saved key can&apos;t be read</Pill>
                <InfoTip label="the saved key" width={280}>
                  A key is saved but can&apos;t be decrypted any more. Save it again.
                </InfoTip>
              </span>
            )}
            <div className="ml-auto flex items-center gap-2">
              {editing && (
                <button type="button" disabled={!!busy} onClick={() => (setEditing(false), setValues({}), setNote(null))} className={btnQuiet}>
                  Cancel
                </button>
              )}
              <button type="button" disabled={!typed || !!busy} onClick={() => void run("test")} className={btnGhost}>
                {busy === "test" ? "Testing…" : "Test"}
              </button>
              <button type="submit" disabled={!typed || !canSave || !!busy} className={btnPrimary}>
                {busy === "save" ? "Saving…" : "Save"}
              </button>
            </div>
          </div>
        </form>
      )}

      <div className="mt-2 empty:hidden">{note && <Note ok={note.ok}>{note.text}</Note>}</div>
      {children}
    </section>
  );
}

const DEMO_LOCK = {
  env: "Demo data is switched on for this whole server.",
  nokeys: "There is no DataForSEO key yet, so demo data is all there is. Add a key to scan for real.",
} as const;

export function DataForSeoCard({ status, onStatus, onBalance }: { status: SettingsStatus; onStatus: (s: SettingsStatus) => void; onBalance: (usd: number) => void }) {
  const admin = !!useWorkspace()?.admin;
  const [busy, setBusy] = useState(false);
  const setDemo = async (on: boolean) => {
    setBusy(true);
    try {
      onStatus(await api<SettingsStatus>("", "PATCH", { demo: on }));
    } catch {
      // The switch simply stays where it was.
    } finally {
      setBusy(false);
    }
  };
  return (
    <KeyCard
      provider="dataforseo"
      title="DataForSEO"
      idle="Not connected"
      state={status.dataforseo}
      status={status}
      onStatus={onStatus}
      onBalance={onBalance}
      fields={[
        { name: "login", placeholder: "API login" },
        { name: "password", placeholder: "API password", secret: true },
      ]}
      tip={
        <>
          Where rank and profile data comes from. You pay DataForSEO directly, at cost. Get an API login and password at app.dataforseo.com/api-access (their smallest top-up is $50). Test is free: it reads the account balance.
        </>
      }
    >
      {/* Admins only; anyone else sees it only while it's on, to turn it off. */}
      {(admin || status.demo.on) && (
        <div className="mt-4 flex items-center justify-between gap-3 border-t border-border pt-4">
          <div className="flex items-center gap-0.5 text-small font-medium">
            Demo data
            <InfoTip label="demo data" width={264}>
              Runs every tool on built-in sample data instead of DataForSEO: nothing is billed, and results are marked Demo. {status.demo.locked ? DEMO_LOCK[status.demo.locked] : "Turn it on to try things out or take screenshots without spending."}
            </InfoTip>
          </div>
          <Switch label="Demo data" checked={status.demo.on} disabled={busy || !!status.demo.locked || !status.storage} onChange={(on) => void setDemo(on)} />
        </div>
      )}
    </KeyCard>
  );
}

export function PlacesCard({ status, onStatus }: { status: SettingsStatus; onStatus: (s: SettingsStatus) => void }) {
  return (
    <KeyCard
      provider="places"
      title="Google Places"
      idle="Off"
      state={status.places}
      status={status}
      onStatus={onStatus}
      fields={[{ name: "key", placeholder: "API key", secret: true }]}
      tip={
        <>
          Optional. Gives the business picker instant suggestions as you type. Without it the picker searches through DataForSEO, at about $0.002 a search. Create a key in Google Cloud with Places API (New) enabled. Test makes one autocomplete request.
        </>
      }
    />
  );
}
