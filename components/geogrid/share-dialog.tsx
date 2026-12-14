"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowSquareOut, Check, Code, Copy, ImageSquare, LinkSimple, X } from "@phosphor-icons/react";
import { focusRing } from "@/components/ui/controls";
import { InfoTip } from "@/components/ui/tooltip";
import { scanStore } from "@/lib/geogrid/store";
import type { Scan } from "@/tools/geogrid/types";

const shareUrl = (token: string) => `${window.location.origin}/share/${token}`;
/** Share pages allow framing (and only they do), so a report can sit inside a client portal, GoHighLevel or Looker Studio. */
/** A shared scan's heatmap as a PNG, for chats, emails and reports (app/share/[token]/heatmap.png). */
export const imageUrl = (token: string) => `${shareUrl(token)}/heatmap.png`;
export const embedCode = (token: string) => `<iframe src="${shareUrl(token)}" width="100%" height="720" style="border:0;border-radius:12px" loading="lazy" referrerpolicy="no-referrer" title="Local SEO report"></iframe>`;

/**
 * Turn a scan's public link on or off, and copy it. When the business has more than
 * one keyword, a switch picks between a link to this keyword and one to all of them.
 */
export function ShareDialog({ scan, keywords, onClose }: { scan: Scan; keywords: number; onClose: () => void }) {
  const [scope, setScope] = useState<"one" | "all">("one");
  const [allToken, setAllToken] = useState<string | null>(null);
  const endpoint = `/api/geogrid/scans/${encodeURIComponent(scan.id)}/share`;
  useEffect(() => {
    if (keywords < 2) return;
    let alive = true;
    fetch(endpoint)
      .then((r) => (r.ok ? (r.json() as Promise<{ allToken?: string | null }>) : null))
      .then((body) => alive && body && setAllToken(body.allToken ?? null))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [endpoint, keywords]);

  const all = scope === "all";
  const tab = (on: boolean) => `h-8 flex-1 rounded-full px-3 text-small font-medium transition-colors ${on ? "bg-surface text-fg shadow-sm" : "text-fg-muted hover:text-fg"} ${focusRing}`;
  const scopes =
    keywords > 1 ? (
      <div role="radiogroup" aria-label="What to share" className="mt-5 flex gap-1 rounded-full bg-chip p-1">
        <button type="button" role="radio" aria-checked={!all} onClick={() => setScope("one")} className={tab(!all)}>
          This keyword
        </button>
        <button type="button" role="radio" aria-checked={all} onClick={() => setScope("all")} className={tab(all)}>
          All {keywords} keywords
        </button>
      </div>
    ) : null;

  return (
    <ShareLinkDialog
      key={scope}
      image={!all}
      token={all ? allToken : (scan.shareToken ?? null)}
      endpoint={all ? `${endpoint}?scope=all` : endpoint}
      onToken={(token) => (all ? setAllToken(token) : scanStore.setShareToken(scan.id, token))}
      onClose={onClose}
      top={scopes}
      note={all ? <>One page with the newest scan of each keyword for {scan.business.name}. New scans show up on it by themselves.</> : <>Just &ldquo;{scan.keyword}&rdquo;, as of this scan.</>}
    >
      A read-only page: the map, the numbers and the competitors. No login. It never shows your other businesses or what scans cost. Anyone with the link can open it until you turn it off; a new link gets a new address.
    </ShareLinkDialog>
  );
}

/**
 * The dialog itself, for anything with a share endpoint: POST turns the link on
 * and returns `{ token }`, DELETE turns it off. `children` is the explanation
 * behind the (i). `image`: the link is a scan's, so it has a heatmap image to copy too.
 */
export function ShareLinkDialog({ token, endpoint, onToken, onClose, children, top, note, image = false }: { token: string | null; endpoint: string; onToken: (token: string | null) => void; onClose: () => void; children: React.ReactNode; top?: React.ReactNode; note?: React.ReactNode; image?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<"link" | "embed" | "image" | null>(null);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    panel.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const call = async (method: "POST" | "DELETE") => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(endpoint, { method });
      const body = (await res.json().catch(() => ({}))) as { token?: string; error?: string };
      if (!res.ok) throw new Error(body.error || "That didn't work. Try again.");
      onToken(method === "POST" ? (body.token ?? null) : null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const copy = async (what: "link" | "embed" | "image" = "link") => {
    if (!token) return;
    const text = what === "embed" ? embedCode(token) : what === "image" ? imageUrl(token) : shareUrl(token);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const el = document.createElement("textarea");
      el.value = text;
      el.style.position = "fixed";
      el.style.opacity = "0";
      document.body.appendChild(el);
      el.select();
      document.execCommand("copy");
      el.remove();
    }
    setCopied(what);
    setTimeout(() => setCopied(null), 1800);
  };

  const primary = `inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-[10px] btn-primary px-4 text-small font-semibold disabled:opacity-50 ${focusRing}`;
  return (
    <div className="fixed inset-0 z-50 grid place-items-end bg-scrim p-0 sm:place-items-center sm:p-6" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={panel} role="dialog" aria-modal="true" aria-labelledby="share-title" className="gg-fade-up w-full rounded-t-card border border-border bg-surface p-5 shadow-float sm:max-w-[460px] sm:rounded-card sm:p-6">
        <div className="flex items-center gap-3">
          <div className="grid size-10 shrink-0 place-items-center rounded-full bg-chip text-fg-muted">
            <LinkSimple weight="bold" className="size-[18px]" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 id="share-title" className="flex h-10 items-center gap-1 text-title font-semibold">
              Share link
              <InfoTip label="share links" width={280}>
                {children}
              </InfoTip>
            </h2>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className={`-mr-1 grid size-8 shrink-0 place-items-center rounded-full text-fg-muted hover:bg-hover hover:text-fg ${focusRing}`}>
            <X weight="bold" className="size-3.5" />
          </button>
        </div>

        {top}
        {note && <p className="mt-3 text-small text-fg-muted">{note}</p>}

        {token ? (
          <>
            <div className={`${top || note ? "mt-4" : "mt-5"} flex items-center gap-2`}>
              <input readOnly value={shareUrl(token)} aria-label="Share link" onFocus={(e) => e.currentTarget.select()} className="h-10 min-w-0 flex-1 rounded-[12px] border border-border-strong bg-surface-2 px-3 font-mono text-caption text-fg outline-none focus:border-fg" />
              <button type="button" data-autofocus onClick={() => void copy()} className={`${primary} w-[104px]`}>
                {copied === "link" ? <Check weight="bold" className="size-4" /> : <Copy weight="bold" className="size-4" />}
                {copied === "link" ? "Copied" : "Copy"}
              </button>
            </div>
            <div className="mt-4 flex items-center justify-between gap-3 text-small">
              <a href={shareUrl(token)} target="_blank" rel="noreferrer" className={`inline-flex items-center gap-1.5 rounded font-medium text-fg underline decoration-border-strong underline-offset-2 hover:decoration-fg ${focusRing}`}>
                Preview <ArrowSquareOut weight="bold" className="size-3.5" />
              </a>
              <button type="button" onClick={() => void copy("embed")} className={`${image ? "" : "mr-auto "}inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 font-medium hover:bg-hover ${focusRing}`}>
                {copied === "embed" ? <Check weight="bold" className="size-3.5" /> : <Code weight="bold" className="size-3.5" />}
                {copied === "embed" ? "Copied" : "Embed"}
              </button>
              {image && (
                <button type="button" onClick={() => void copy("image")} title="Copy a link to the heatmap as a PNG" className={`-ml-2 mr-auto inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 font-medium hover:bg-hover ${focusRing}`}>
                  {copied === "image" ? <Check weight="bold" className="size-3.5" /> : <ImageSquare weight="bold" className="size-3.5" />}
                  {copied === "image" ? "Copied" : "Image"}
                </button>
              )}
              <button type="button" disabled={busy} onClick={() => void call("DELETE")} className={`rounded-full px-3 py-1.5 font-medium text-bad hover:bg-bad-soft disabled:opacity-50 ${focusRing}`}>
                {busy ? "Turning off…" : "Turn off link"}
              </button>
            </div>
          </>
        ) : (
          <div className={top || note ? "mt-4" : "mt-5"}>
            <button type="button" data-autofocus disabled={busy} onClick={() => void call("POST")} className={`${primary} w-full`}>
              <LinkSimple weight="bold" className="size-4" /> {busy ? "Creating…" : "Create share link"}
            </button>
          </div>
        )}
        {error && <p role="alert" className="mt-3 text-caption text-bad">{error}</p>}
      </div>
    </div>
  );
}
