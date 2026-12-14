"use client";

/**
 * The White-label portal add-on ($20/mo): its card under Billing (add it, cancel it) and the
 * custom domain card under Whitelabel (connect reports.agency.com, see the DNS record, check it).
 * Both read /api/portal-domain; the add-on itself is /api/billing/addon.
 */
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ArrowsClockwise, Check, Globe } from "@phosphor-icons/react";
import { useWorkspace } from "@/components/account/workspace";
import { subscribed } from "@/lib/server/entitlements";
import type { PortalDomain } from "@/lib/server/portal-domains";
import { btnDanger, btnGhost, btnPrimary, card, CardHead, CopyButton, input, Note, Pill } from "./parts";

export const ADDON_PRICE = "$20/mo";

/** Where client links live without a custom domain: the app's own host (app.heatmapseo.com on the hosted app). */
const appHost = () => (typeof window === "undefined" ? "the app" : window.location.host);

interface DomainState {
  addon: boolean;
  available: boolean;
  domain: PortalDomain | null;
  cnameTarget: string | null;
}

async function call<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(path, { method, ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
  const json = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !json) throw new Error(json?.error || `That didn't work (${res.status}).`);
  return json;
}

function useDomain() {
  const [state, setState] = useState<DomainState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    call<DomainState>("/api/portal-domain")
      .then((s) => {
        setState(s);
        setError(null);
      })
      .catch((e: Error) => setError(e.message));
  }, []);
  useEffect(load, [load]);
  // While the domain waits for DNS and SSL, look again every 20 seconds.
  const pending = state?.domain && state.domain.status !== "active";
  useEffect(() => {
    if (!pending) return;
    const t = setInterval(load, 20_000);
    return () => clearInterval(t);
  }, [pending, load]);
  return { state, setState, error, load };
}

const STATUS: Record<PortalDomain["status"], { tone: "good" | "warn" | "plain"; label: string }> = {
  active: { tone: "good", label: "Live" },
  pending: { tone: "warn", label: "Waiting for DNS" },
  error: { tone: "plain", label: "Needs a fix" },
};

/* ───────────── Billing → Add-ons ───────────── */

export function AddonsCard() {
  const ws = useWorkspace();
  const { state, setState, error } = useDomain();
  const [asking, setAsking] = useState<"add" | "cancel" | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  if (!ws) return null;
  // Custom domains need Cloudflare for SaaS on the server. Without it (most self-hosts) there's nothing to sell or set.
  if (!ws.portalDomains && !state?.addon && !state?.domain) return null;
  const manager = ws.role === "owner" || ws.role === "admin";
  const on = !!state?.addon;
  const pro = subscribed(ws.plan);

  const change = async (next: boolean) => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await call<{ on: boolean }>("/api/billing/addon", "POST", { on: next });
      setState((s) => (s ? { ...s, addon: r.on, domain: r.on ? s.domain : null } : s));
      setMsg({ ok: true, text: r.on ? "Added. Now connect your domain under Whitelabel." : `Cancelled. Client links are back on ${appHost()}.` });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "That didn't work." });
    } finally {
      setBusy(false);
      setAsking(null);
    }
  };

  return (
    <section aria-label="Add-ons" className={`${card} p-5`}>
      <CardHead title="Add-ons" tip="Extras on top of Pro. Each one is its own line on the same monthly bill, and you can cancel it any time." />
      <div className="mt-4 rounded-[14px] border border-line">
        <div className="flex items-start gap-3.5 p-4">
          <span className="grid size-10 shrink-0 place-items-center rounded-[10px] border border-line bg-surface-2 text-fg">
            <Globe className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="flex flex-wrap items-center gap-2 text-body font-semibold text-fg-strong">
              White-label portal {on && <Pill tone="good">Active</Pill>}
            </h3>
            <p className="mt-0.5 text-small text-fg-muted">Client portals on your own domain, with no HeatmapSEO name.</p>
            {!on && (
              <p className="mt-2 flex flex-wrap gap-x-3.5 gap-y-1 text-caption text-fg-subtle">
                {["Your own domain", "SSL included", "All your clients"].map((t) => (
                  <span key={t} className="inline-flex items-center gap-1.5">
                    <Check weight="bold" className="size-[13px] text-good" />
                    {t}
                  </span>
                ))}
              </p>
            )}
          </div>
          <b className="shrink-0 text-body font-semibold text-fg-strong">
            $20<span className="text-small font-medium text-fg-muted">/mo</span>
          </b>
        </div>
        {on && state && (
          <dl className="grid grid-cols-[120px_minmax(0,1fr)] gap-y-2 border-t border-line px-4 py-3 text-small max-sm:grid-cols-[96px_minmax(0,1fr)]">
            <dt className="text-fg-muted">Domain</dt>
            <dd className="truncate font-medium text-fg">{state.domain?.hostname ?? "Not connected yet"}</dd>
            <dt className="text-fg-muted">Status</dt>
            <dd className={`font-medium ${state.domain?.status === "active" ? "text-good" : "text-fg"}`}>{state.domain ? (state.domain.status === "active" ? "● Live" : STATUS[state.domain.status].label) : "Waiting for a domain"}</dd>
          </dl>
        )}
        <div className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-3">
          {!pro ? (
            <>
              <p className="text-small text-fg-muted">The add-on goes with Pro.</p>
              <Link href="/upgrade" className={`${btnPrimary} ml-auto`}>
                Get Pro first
              </Link>
            </>
          ) : !manager ? (
            <p className="text-small text-fg-muted">Only the workspace&rsquo;s owner or an admin can change add-ons.</p>
          ) : on ? (
            <>
              {asking === "cancel" ? (
                <>
                  <p className="text-small font-medium text-fg">Cancel it? Your domain stops working and client links go back to {appHost()}.</p>
                  <div className="ml-auto flex gap-2">
                    <button type="button" className={btnGhost} onClick={() => setAsking(null)} disabled={busy}>
                      Keep it
                    </button>
                    <button type="button" className={`${btnDanger} !h-10 !px-3.5 !text-small`} onClick={() => change(false)} disabled={busy}>
                      {busy ? "Cancelling…" : "Yes, cancel"}
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <button type="button" className={btnDanger} onClick={() => setAsking("cancel")}>
                    Cancel add-on
                  </button>
                  <Link href="/settings/whitelabel" className={`${btnGhost} ml-auto`}>
                    Domain settings
                  </Link>
                </>
              )}
            </>
          ) : asking === "add" ? (
            <>
              <p className="text-small font-medium text-fg">Add it for {ADDON_PRICE}? You pay today for the rest of this month, then it&rsquo;s on your normal bill.</p>
              <div className="ml-auto flex gap-2">
                <button type="button" className={btnGhost} onClick={() => setAsking(null)} disabled={busy}>
                  Not now
                </button>
                <button type="button" className={btnPrimary} onClick={() => change(true)} disabled={busy}>
                  {busy ? "Adding…" : `Add for ${ADDON_PRICE}`}
                </button>
              </div>
            </>
          ) : (
            <button type="button" className={`${btnPrimary} ml-auto`} onClick={() => setAsking("add")} disabled={!state}>
              Add
            </button>
          )}
        </div>
      </div>
      {(msg || error) && (
        <div className="mt-3">
          <Note ok={msg ? msg.ok : false}>{msg?.text ?? error}</Note>
        </div>
      )}
    </section>
  );
}

/* ───────────── Whitelabel → Custom domain ───────────── */

export function DomainCard() {
  const ws = useWorkspace();
  const { state, setState, error, load } = useDomain();
  const [host, setHost] = useState("");
  const [busy, setBusy] = useState<"save" | "check" | "remove" | null>(null);
  const [asking, setAsking] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  if (!ws) return null;
  // Without Cloudflare for SaaS there's nothing to set, unless a paid add-on or a domain is left over. A self-host's add-on is always on, so it alone doesn't count.
  if (!ws.portalDomains && !(ws.plan !== "selfhost" && state?.addon) && !state?.domain) return null;
  const manager = ws.role === "owner" || ws.role === "admin";
  const d = state?.domain ?? null;

  const run = async (kind: "save" | "check" | "remove", method: "PUT" | "DELETE", hostname?: string) => {
    setBusy(kind);
    setMsg(null);
    try {
      const next = await call<DomainState>("/api/portal-domain", method, method === "PUT" ? { hostname } : undefined);
      setState(next);
      if (kind === "save") setHost("");
      setMsg(kind === "remove" ? { ok: true, text: `Removed. Client links are back on ${appHost()}.` } : next.domain?.status === "active" ? { ok: true, text: "It's live." } : null);
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "That didn't work." });
    } finally {
      setBusy(null);
      setAsking(false);
    }
  };

  return (
    <section aria-label="Custom domain" className={`${card} p-5`}>
      <CardHead
        title="Custom domain"
        tip="Put every client's portal on your own domain, like reports.youragency.com, with no HeatmapSEO name. One domain for the whole workspace. Part of the White-label portal add-on."
        right={d ? <Pill tone={STATUS[d.status].tone}>{STATUS[d.status].label}</Pill> : state?.addon ? undefined : <Pill tone="plain">{ADDON_PRICE} add-on</Pill>}
      />
      {!state ? (
        <p className="mt-3 text-small text-fg-muted">{error ?? "Loading…"}</p>
      ) : !state.addon ? (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <p className="text-body text-fg-muted">Client portals on reports.youragency.com, with no HeatmapSEO name. {ADDON_PRICE}.</p>
          <Link href="/settings/billing" className={`${btnPrimary} ml-auto`}>
            Add in Billing
          </Link>
        </div>
      ) : !d ? (
        <form
          className="mt-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (host.trim()) void run("save", "PUT", host);
          }}
        >
          <p className="text-body text-fg-muted">Use a subdomain you own. Client links become yourdomain/their-link.</p>
          <div className="mt-3 flex gap-2 max-sm:flex-col">
            <input value={host} onChange={(e) => setHost(e.target.value)} placeholder="reports.youragency.com" aria-label="Domain" className={input} disabled={!manager || !!busy} autoCapitalize="none" spellCheck={false} />
            <button type="submit" className={`${btnPrimary} shrink-0`} disabled={!manager || !host.trim() || !!busy}>
              {busy === "save" ? "Connecting…" : "Connect"}
            </button>
          </div>
          {!manager && <p className="mt-2 text-caption text-fg-subtle">Only the workspace&rsquo;s owner or an admin can set the domain.</p>}
        </form>
      ) : (
        <div className="mt-3">
          <p className="text-body">
            <b className="font-semibold text-fg-strong">{d.hostname}</b>
            {d.status === "active" && <span className="text-fg-muted"> · client links are {d.base}/&hellip;</span>}
          </p>
          {d.status !== "active" && (
            <>
              <p className="mt-3 text-small text-fg-muted">Add this record where you manage DNS for {d.hostname.split(".").slice(-2).join(".")} (Cloudflare, GoDaddy, Namecheap…). If it&rsquo;s on Cloudflare, leave the proxy off (grey cloud).</p>
              <div className="mt-2 grid grid-cols-[72px_minmax(0,1fr)_minmax(0,1.4fr)_auto] items-center gap-x-3 gap-y-1 rounded-[12px] border border-line bg-surface-2 px-3.5 py-2.5 text-small max-sm:grid-cols-[minmax(0,1fr)_auto]">
                <span className="text-caption text-fg-subtle max-sm:hidden">Type</span>
                <span className="text-caption text-fg-subtle max-sm:hidden">Name</span>
                <span className="text-caption text-fg-subtle max-sm:hidden">Target</span>
                <span className="max-sm:hidden" />
                <code className="font-code max-sm:hidden">CNAME</code>
                <code className="truncate font-code max-sm:hidden">{d.dns.name}</code>
                <code className="truncate font-code max-sm:col-start-1">{d.dns.target}</code>
                <CopyButton text={d.dns.target} className="!h-8 !px-2.5 !text-caption" />
              </div>
              {d.detail && <p className="mt-2 text-caption leading-[1.45] text-fg-muted">{d.detail}</p>}
            </>
          )}
          {manager && (
            <div className="mt-4 flex flex-wrap items-center gap-2">
              {asking ? (
                <>
                  <p className="text-small font-medium">Remove {d.hostname}? Links already sent on it stop working.</p>
                  <div className="ml-auto flex gap-2">
                    <button type="button" className={btnGhost} onClick={() => setAsking(false)} disabled={!!busy}>
                      Keep it
                    </button>
                    <button type="button" className={`${btnDanger} !h-10 !px-3.5 !text-small`} onClick={() => run("remove", "DELETE")} disabled={!!busy}>
                      {busy === "remove" ? "Removing…" : "Yes, remove"}
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <button type="button" className={btnDanger} onClick={() => setAsking(true)}>
                    Remove domain
                  </button>
                  {d.status !== "active" && (
                    <button type="button" className={`${btnGhost} ml-auto`} onClick={() => run("check", "PUT", d.hostname)} disabled={!!busy}>
                      <ArrowsClockwise weight="bold" className={`size-4 ${busy === "check" ? "animate-spin" : ""}`} /> Check now
                    </button>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      )}
      {msg && (
        <div className="mt-3">
          <Note ok={msg.ok}>{msg.text}</Note>
        </div>
      )}
      {state && !state.available && state.addon && <p className="mt-3 text-caption text-fg-subtle">Custom domains aren&rsquo;t set up on this server.</p>}
      {/* load is exposed for retry after an error */}
      {error && state && (
        <button type="button" className={`${btnGhost} mt-3`} onClick={load}>
          Try again
        </button>
      )}
    </section>
  );
}
