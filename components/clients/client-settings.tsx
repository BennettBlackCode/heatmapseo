"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowSquareOut, ArrowsClockwise, Check, Eye, Trash } from "@phosphor-icons/react";
import { useWorkspace } from "@/components/account/workspace";
import { BrandMark } from "@/components/branding/brand";
import { MiniHeatmap } from "@/components/geogrid/rank-pin";
import { RepeatChip } from "@/components/geogrid/repeat-chip";
import { CardHead, CopyButton, Note, Pill, btnQuiet, input, label } from "@/components/settings/parts";
import { btnOutline, focusRing, Switch } from "@/components/ui/controls";
import { useSavedBranding } from "@/lib/branding/client";
import type { ClientPortfolio } from "@/lib/clients/portfolio";
import { MAIN_SECTIONS, type PortalSection } from "@/lib/clients/portal";
import { type PortalPatch, type PortalState } from "@/lib/clients/portal-client";
import { clientStore } from "@/lib/clients/store";
import { MAX_LABEL, MAX_NOTE, type Client } from "@/lib/clients/types";
import { fmtDate } from "@/lib/geogrid/format";
import { gridLabel } from "@/tools/geogrid/grid";
import { runsPerMonth } from "@/tools/geogrid/schedule";
import { variantLabel } from "@/tools/geogrid/scan";
import type { ScanSchedule } from "@/tools/geogrid/types";
import { card } from "./parts";

type Portal = { state: PortalState | null; error: string | null; update: (p: PortalPatch) => Promise<PortalState>; rotate: () => Promise<PortalState> };
type Msg = { ok: boolean; text: string } | null;

const pad = `${card} p-[22px] max-nav:p-4`;
const lead = "mt-3 text-body font-medium text-fg-muted";
const frow = "grid grid-cols-[132px_minmax(0,1fr)] gap-x-4 gap-y-2 border-b border-line py-4 last:border-b-0 last:pb-0 max-sm:grid-cols-1";
const lbl = "text-small font-semibold text-fg";
const hint = "text-caption leading-[1.45] font-medium text-fg-subtle";
const btnBad = `${btnOutline} !text-bad hover:!border-bad`;
const err = (e: unknown) => (e instanceof Error ? e.message : "That didn't work. Try again.");

/* ───────────── Client portal ───────────── */

function PortalCard({ portal }: { portal: Portal }) {
  const branding = useSavedBranding();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const s = portal.state;
  const on = !!s?.on;
  const url = s?.url ?? "";
  // A link that isn't on the app's /share is on the workspace's own domain (the white-label add-on).
  const ownDomain = url && !url.includes("/share/") ? new URL(url).host : null;

  const toggle = async (v: boolean) => {
    setAsking(false);
    try {
      await portal.update({ on: v });
      setMsg({ ok: true, text: v ? "Saved. The link is on." : "Saved. The link is off." });
    } catch (e) {
      setMsg({ ok: false, text: err(e) });
    }
  };
  const rotate = async () => {
    setBusy(true);
    try {
      await portal.rotate();
      setAsking(false);
      setMsg({ ok: true, text: "New link made. The old one is off." });
    } catch (e) {
      setMsg({ ok: false, text: err(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="Client portal" className={pad}>
      <CardHead
        title="Client portal"
        tip="A page for your client with their newest results. No login. It never shows your other clients or what scans cost. Anyone with the link can open it until you turn it off."
        right={
          s && (
            <>
              <Pill tone={on ? "good" : "plain"}>{on ? "On" : "Off"}</Pill>
              <Switch label="Client portal" checked={on} onChange={(v) => void toggle(v)} />
            </>
          )
        }
      />
      <p className={lead}>One link for your client. It always shows their newest scans.</p>
      {portal.error && <p className="mt-3 text-small font-medium text-bad">{portal.error}</p>}

      {on && s?.url && (
        <div className="mt-4 grid border-t border-line">
          <div className={frow}>
            <span className={`${lbl} pt-[9px] max-sm:pt-0`}>Link</span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <input readOnly value={url} aria-label="Portal link" onFocus={(e) => e.currentTarget.select()} className={`${input} bg-surface-2 font-mono text-caption`} />
                <CopyButton text={url} className="w-[96px]" />
              </div>
              <div className="mt-2.5 flex flex-wrap items-center gap-x-1.5 gap-y-1">
                <a href={url} target="_blank" rel="noreferrer" className={`${btnQuiet} inline-flex items-center gap-1.5`}>
                  <ArrowSquareOut weight="bold" className="size-[13px]" /> Open
                </a>
                <button type="button" onClick={() => setAsking((v) => !v)} className={`${btnQuiet} inline-flex items-center gap-1.5`}>
                  <ArrowsClockwise weight="bold" className="size-[13px]" /> Make a new link
                </button>
              </div>
              {asking && (
                <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-2.5 rounded-[12px] bg-warn-soft py-2.5 pr-2.5 pl-3.5 text-small font-medium">
                  <span className="min-w-[200px] flex-1">The old link stops working right away. Send your client the new one.</span>
                  <button type="button" onClick={() => setAsking(false)} className={`${btnOutline} !h-8 !px-3`}>
                    Cancel
                  </button>
                  <button type="button" disabled={busy} onClick={() => void rotate()} className={`${btnBad} !h-8 !px-3`}>
                    {busy ? "Making it…" : "Make a new link"}
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className={frow}>
            <span className={lbl}>Look</span>
            <div className="flex items-center gap-3 rounded-[12px] border border-line bg-surface-2 px-3.5 py-3 max-sm:flex-wrap">
              {branding && (branding.name || branding.logo) && <BrandMark branding={branding} />}
              <span className="min-w-0 flex-1 text-small font-medium text-fg-muted">
                <b className="block font-semibold text-fg">{branding?.name ?? "Your brand"}</b>
                {branding?.hideBranding || ownDomain ? "Your logo and color. No HeatmapSEO name." : "Your logo and color. A small “Powered by HeatmapSEO” line sits at the bottom."}
              </span>
              <Link href="/settings/whitelabel" className={`rounded text-caption font-medium text-fg underline decoration-border-strong underline-offset-2 hover:decoration-fg ${focusRing}`}>
                Settings → Whitelabel
              </Link>
            </div>
          </div>

          <div className={frow}>
            <span className={lbl}>Custom domain</span>
            {ownDomain ? (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-[12px] border border-line bg-surface-2 px-3.5 py-3">
                <span className="min-w-[220px] flex-1 text-small font-medium text-fg-muted">
                  <b className="flex items-center gap-2 font-semibold text-fg">
                    {ownDomain} <Pill tone="good">Live</Pill>
                  </b>
                  This link is on your own domain, with no HeatmapSEO name.
                </span>
                <Link href="/settings/whitelabel" className={`rounded text-caption font-medium text-fg underline decoration-border-strong underline-offset-2 hover:decoration-fg ${focusRing}`}>
                  Settings → Whitelabel
                </Link>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-[12px] border border-dashed border-dash p-3.5">
                <span className="min-w-[220px] flex-1 text-small font-medium text-fg-muted">
                  <b className="flex items-center gap-2 font-semibold text-fg">
                    Your own domain <Pill tone="plain">$20/mo add-on</Pill>
                  </b>
                  Put every client&rsquo;s portal on reports.youragency.com, with no HeatmapSEO name.
                </span>
                <Link href="/settings/whitelabel" className={btnOutline}>
                  Set up a domain
                </Link>
              </div>
            )}
          </div>
        </div>
      )}
      {s && !on && <p className={`${hint} mt-3`}>{s.url ? "The link is off. Anyone who opens it sees “This report is off”. Turn it on to get the same link back." : "Turn it on to make a link for your client."}</p>}
      <div className="mt-3.5">
        <Note ok={msg?.ok}>{msg?.text}</Note>
      </div>
    </section>
  );
}

/* ───────────── What the portal shows ───────────── */

function Tog({ name, sub, on, onChange, children }: { name: string; sub: string; on: boolean; onChange: (v: boolean) => void; children?: React.ReactNode }) {
  return (
    <div className="border-t border-line py-3 first:border-t-0">
      <div className="flex items-center gap-4">
        <span className="min-w-0 flex-1">
          <b className={`block text-small leading-[1.4] font-semibold ${on ? "text-fg" : "text-fg-muted"}`}>{name}</b>
          <small className={`block ${hint}`}>{sub}</small>
        </span>
        <Switch label={name} checked={on} onChange={onChange} />
      </div>
      {on && children && <div className="mt-2.5">{children}</div>}
    </div>
  );
}

function ShowsCard({ portal, p }: { portal: Portal; p: ClientPortfolio }) {
  const [msg, setMsg] = useState<Msg>(null);
  const s = portal.state;
  if (!s) return null;
  const { settings, keywords } = s;
  const save = async (patch: PortalPatch, text = "Saved.") => {
    try {
      await portal.update(patch);
      setMsg({ ok: true, text });
    } catch (e) {
      setMsg({ ok: false, text: err(e) });
    }
  };
  const setSection = (k: PortalSection, v: boolean) => {
    if (!v && MAIN_SECTIONS.includes(k) && !MAIN_SECTIONS.some((x) => x !== k && settings.sections[x])) return setMsg({ ok: false, text: "Keep at least one section on the portal." });
    void save({ sections: { [k]: v } });
  };
  const toggleKeyword = (kw: string) => {
    const hide = !settings.hiddenKeywords.includes(kw);
    if (hide && keywords.filter((k) => !settings.hiddenKeywords.includes(k)).length <= 1) return setMsg({ ok: false, text: "Keep at least one keyword on the portal. Or turn Heatmaps off." });
    const next = hide ? [...settings.hiddenKeywords, kw] : settings.hiddenKeywords.filter((k) => k !== kw);
    void save({ hiddenKeywords: next }, hide ? `Saved. “${kw}” is hidden from the portal.` : "Saved.");
  };
  const shown = keywords.filter((k) => !settings.hiddenKeywords.includes(k)).length;
  const sub: Record<PortalSection, string> = {
    heatmaps: "The newest map for each keyword.",
    trend: "Average rank over the last 12 weeks.",
    audit: p.audit ? `Newest audit: ${fmtDate(p.audit.createdAt)}, score ${p.audit.score}.` : "Shows after the first audit.",
    reviews: "Rating, new reviews and replies.",
    citations: "Sites that list the business, and what to fix.",
    ai: p.ai ? `Newest check: ${fmtDate(p.ai.createdAt)}.` : "Shows after the first check.",
    rivals: "Names of the businesses that outrank them.",
  };
  const names: Record<PortalSection, string> = { heatmaps: "Heatmaps", trend: "Rank trend", audit: "GBP audit", reviews: "Reviews", citations: "Citations", ai: "AI visibility", rivals: "Top competitors" };
  const grp = "mt-[22px] mb-0.5 text-caption font-semibold text-fg-subtle";

  return (
    <section aria-label="What the portal shows" className={pad}>
      <CardHead
        title="What the portal shows"
        tip="These switches are for this client only. A section with no result yet stays hidden until its first run. Changes show on the portal right away."
        right={
          s.on &&
          s.url && (
            <a href={s.url} target="_blank" rel="noreferrer" className={`${btnQuiet} inline-flex items-center gap-1.5`}>
              <Eye weight="bold" className="size-[13px]" /> Preview portal
            </a>
          )
        }
      />
      <p className={lead}>Turn things on or off for this client.</p>
      <h3 className={grp}>Sections</h3>
      <div className="grid">
        {(["heatmaps", "trend", "audit", "reviews", "citations", "ai", "rivals"] as PortalSection[]).map((k) => (
          <Tog key={k} name={names[k]} sub={sub[k]} on={settings.sections[k]} onChange={(v) => setSection(k, v)}>
            {k === "heatmaps" && keywords.length > 0 && (
              <>
                <div role="group" aria-label="Keywords on the portal" className="flex flex-wrap gap-1.5">
                  {keywords.map((kw) => {
                    const visible = !settings.hiddenKeywords.includes(kw);
                    return (
                      <button key={kw} type="button" aria-pressed={visible} onClick={() => toggleKeyword(kw)} className={`inline-flex h-[30px] items-center gap-1.5 rounded-full border pr-[11px] pl-[9px] text-caption font-medium whitespace-nowrap transition-colors ${focusRing} ${visible ? "border-inverse bg-inverse text-inverse-fg" : "border-border-strong bg-surface text-fg-subtle line-through decoration-icon hover:border-icon"}`}>
                        {visible && <Check weight="bold" className="size-3" />}
                        {kw}
                      </button>
                    );
                  })}
                </div>
                <span className={`mt-1.5 block ${hint}`}>{shown === keywords.length ? `All ${keywords.length} keyword${keywords.length === 1 ? " is" : "s are"} on the portal. Click one to hide it.` : `Showing ${shown} of ${keywords.length} keywords.`}</span>
              </>
            )}
          </Tog>
        ))}
      </div>
      <h3 className={grp}>Extras</h3>
      <div className="grid">
        <Tog name="Past scans" sub="Your client can look back at older scans, not just the newest." on={settings.past} onChange={(v) => void save({ past: v })} />
        <Tog name="Download PDF button" sub="A button to save the report as a PDF." on={settings.pdf} onChange={(v) => void save({ pdf: v })} />
      </div>
      <div className="mt-3.5">
        <Note ok={msg?.ok}>{msg?.text}</Note>
      </div>
    </section>
  );
}

/* ───────────── Scan schedule ───────────── */

function ScheduleCard({ p, schedules }: { p: ClientPortfolio; schedules: ScanSchedule[] }) {
  const ws = useWorkspace();
  const of = (kw: string) => schedules.find((s) => s.keyword === kw);
  const repeating = p.keywords.filter((k) => of(k.keyword)?.active).length;
  const perMonth = Math.round(p.keywords.reduce((n, k) => {
    const s = of(k.keyword);
    return n + (s?.active ? runsPerMonth(s.rule) * Math.max(1, s.sources?.length ?? 1) : 0);
  }, 0));
  return (
    <section aria-label="Scan schedule" className={pad}>
      <CardHead
        title="Scan schedule"
        tip="Each keyword scans again on its own schedule, with its own grid. Click one to pause, resume or stop it. To set how often, start a new scan of the keyword and pick Repeat."
        right={<Pill tone={repeating ? "good" : "plain"}>{repeating ? `${repeating} of ${p.keywords.length} repeating` : "Off"}</Pill>}
      />
      <p className={lead}>Scan this client&apos;s keywords again by themselves.</p>
      {p.keywords.length ? (
        <ul className="mt-4 overflow-hidden rounded-[12px] border border-line">
          {p.keywords.map((k) => {
            const s = of(k.keyword);
            return (
              <li key={k.keyword} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-line px-3 py-[9px] text-small first:border-t-0">
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-map-land p-1">
                  <MiniHeatmap scan={k.latest} className="size-full" />
                </span>
                <span className="min-w-0 flex-1 leading-[1.35]">
                  <b className="block truncate font-semibold text-fg-strong">{k.keyword}</b>
                  <small className="flex items-center gap-1.5 text-caption text-fg-muted">
                    <span className="rounded bg-chip px-1.5 font-mono text-micro">{gridLabel(k.latest.grid)}</span>
                    {variantLabel(k.latest)}
                  </small>
                </span>
                {s ? <RepeatChip schedule={s} /> : <span className="text-caption font-medium text-fg-subtle">Not repeating</span>}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className={`${hint} mt-4`}>No scans yet. Repeat a keyword when you set up its scan.</p>
      )}
      <p className="mt-3.5 text-caption leading-[1.45] font-medium text-fg-muted">
        {perMonth ? (
          <>
            About <b className="font-semibold text-fg">{perMonth}</b> scan{perMonth === 1 ? "" : "s"} a month for this client. {ws?.plan === "selfhost" ? "Each one runs on your DataForSEO key." : "Each one counts toward your plan, or runs on your own DataForSEO key."}
          </>
        ) : (
          "No keywords repeat, so this client uses no scans by itself."
        )}
      </p>
    </section>
  );
}

/* ───────────── Client details ───────────── */

function DetailsCard({ client }: { client: Client }) {
  const [labelText, setLabel] = useState(client.label ?? "");
  const [note, setNote] = useState(client.note ?? "");
  const [msg, setMsg] = useState<Msg>(null);
  const save = async (patch: { label?: string; note?: string }) => {
    const key = Object.keys(patch)[0] as "label" | "note";
    if ((patch[key] ?? "").trim() === (client[key] ?? "")) return;
    try {
      await clientStore.update(client.id, patch);
      setMsg({ ok: true, text: "Saved." });
    } catch (e) {
      setMsg({ ok: false, text: err(e) });
    }
  };
  return (
    <section aria-label="Client details" className={pad}>
      <CardHead title="Client details" tip="Only your team sees these. The business name on the portal comes from Google." />
      <div className="mt-4 grid grid-cols-2 gap-4 max-sm:grid-cols-1">
        <label className="grid min-w-0 gap-1.5">
          <span className={label}>Name</span>
          <input value={client.business.name} readOnly disabled className={input} />
        </label>
        <label className="grid min-w-0 gap-1.5">
          <span className={label}>Label</span>
          <input value={labelText} maxLength={MAX_LABEL} placeholder="Retainer" onChange={(e) => setLabel(e.target.value)} onBlur={() => void save({ label: labelText })} className={input} />
        </label>
        <label className="col-span-full grid min-w-0 gap-1.5">
          <span className={label}>Notes</span>
          <textarea value={note} maxLength={MAX_NOTE} rows={3} onChange={(e) => setNote(e.target.value)} onBlur={() => void save({ note })} className={`${input} h-auto resize-y py-2.5 leading-[1.5]`} />
          <span className={hint}>Only your team sees notes.</span>
        </label>
      </div>
      <div className="mt-3.5">
        <Note ok={msg?.ok}>{msg?.text}</Note>
      </div>
    </section>
  );
}

/* ───────────── Remove client ───────────── */

function RemoveCard({ client }: { client: Client }) {
  const router = useRouter();
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <section aria-label="Remove client" className={`${pad} flex flex-wrap items-center gap-x-5 gap-y-3.5 border-[color-mix(in_srgb,var(--bad)_32%,var(--border))]`}>
      <div className="min-w-[240px] flex-1">
        <h2 className="text-title font-semibold">Remove client</h2>
        <p className="mt-1 text-small font-medium text-fg-muted">Takes {client.business.name} off your client list. Its portal link turns off. Scans you already ran stay in Scans.</p>
        {error && <p className="mt-2 text-caption font-medium text-bad">{error}</p>}
      </div>
      <button
        type="button"
        disabled={busy}
        onBlur={() => setArmed(false)}
        onClick={async () => {
          if (!armed) return setArmed(true);
          setBusy(true);
          try {
            await clientStore.remove(client.id);
            router.push("/clients");
          } catch (e) {
            setError(err(e));
            setBusy(false);
            setArmed(false);
          }
        }}
        className={btnBad}
      >
        <Trash weight="bold" className="size-4" />
        {busy ? "Removing…" : armed ? "Click again to remove" : "Remove client"}
      </button>
    </section>
  );
}

/** The client page's Settings tab: the portal, what it shows, the scan schedule, details and removal. */
export function ClientSettings({ client, p, schedules, portal }: { client: Client; p: ClientPortfolio; schedules: ScanSchedule[]; portal: Portal }) {
  return (
    <div className="grid grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] items-start gap-[18px] max-[1199px]:grid-cols-1">
      <div className="grid min-w-0 gap-[18px]">
        <PortalCard portal={portal} />
        <ShowsCard portal={portal} p={p} />
      </div>
      <div className="grid min-w-0 gap-[18px]">
        <ScheduleCard p={p} schedules={schedules} />
        <DetailsCard client={client} />
        <RemoveCard client={client} />
      </div>
    </div>
  );
}
