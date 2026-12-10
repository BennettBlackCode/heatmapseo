"use client";

import { useState } from "react";
import { Check, Copy } from "@phosphor-icons/react";
import { btnOutline, btnPrimary as uiBtnPrimary, focusRing } from "@/components/ui/controls";
import { InfoTip } from "@/components/ui/tooltip";
import type { SettingsStatus } from "@/lib/server/app-settings";

export type { SettingsStatus };

export const card = "rounded-card border border-border bg-surface";
export const btnGhost = btnOutline;
export const btnPrimary = uiBtnPrimary;
export const btnQuiet = `rounded-lg px-2.5 py-1 text-caption font-medium text-fg-muted transition-colors hover:bg-hover hover:text-fg disabled:opacity-40 ${focusRing}`;
export const btnDanger = `rounded-lg px-2.5 py-1 text-caption font-medium text-bad transition-colors hover:bg-bad-soft disabled:opacity-40 ${focusRing}`;
export const input = "h-10 w-full min-w-0 rounded-[12px] border border-border-strong bg-surface px-3 text-small outline-none transition-colors placeholder:text-fg-subtle focus:border-fg disabled:cursor-not-allowed disabled:bg-surface-2 disabled:opacity-60";
export const label = "text-small font-semibold text-fg";

export const usd = (n: number) => `$${n > 0 && n < 0.1 ? n.toFixed(3) : n.toFixed(2)}`;

/** Talks to the settings routes. Throws the server's own message on failure. */
export async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(`/api/settings${path}`, { method, ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
  const json = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !json) throw new Error(json?.error || `That didn't work (${res.status}).`);
  return json;
}

/** A card's title row: the name, what it is (behind the i), and its state on the right. */
export function CardHead({ title, tip, tipWidth, right }: { title: string; tip: React.ReactNode; tipWidth?: number; right?: React.ReactNode }) {
  return (
    <header className="flex min-h-7 items-center gap-2">
      <h2 className="flex items-center gap-1 text-title font-semibold">
        {title}
        <InfoTip label={title} width={tipWidth ?? 280}>
          {tip}
        </InfoTip>
      </h2>
      {right && <div className="ml-auto flex items-center gap-2">{right}</div>}
    </header>
  );
}

const TONES = { good: "bg-good-soft text-good", warn: "bg-warn-soft text-warn", plain: "bg-chip text-fg", accent: "bg-accent-soft text-accent" } as const;

export function Pill({ tone, children }: { tone: keyof typeof TONES; children: React.ReactNode }) {
  return (
    <span className={`inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full px-2 text-caption font-medium whitespace-nowrap ${TONES[tone]}`}>
      <i className="size-1.5 rounded-full bg-current" />
      {children}
    </span>
  );
}

/** One line under a form: what just happened. Empty takes no room. */
export function Note({ ok, children }: { ok?: boolean; children: React.ReactNode }) {
  return (
    <p role="status" aria-live="polite" className={`text-caption leading-[1.45] font-medium empty:hidden ${ok === undefined ? "" : ok ? "text-good" : "text-bad"}`}>
      {children}
    </p>
  );
}

export async function copyText(text: string) {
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
}

export function CopyButton({ text, label: name = "Copy", primary = false, className = "" }: { text: string; label?: string; primary?: boolean; className?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void copyText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1600);
      }}
      className={`${primary ? btnPrimary : btnGhost} ${className}`}
    >
      {copied ? <Check weight="bold" className="size-4" /> : <Copy weight="bold" className="size-4" />}
      {copied ? "Copied" : name}
    </button>
  );
}

/** A value to copy: shown in full, one click to copy. */
export function CopyField({ value, label: name, mono = true }: { value: string; label: string; mono?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <input readOnly value={value} aria-label={name} onFocus={(e) => e.currentTarget.select()} className={`${input} bg-surface-2 ${mono ? "font-mono text-caption" : ""}`} />
      <CopyButton text={value} className="w-[96px]" />
    </div>
  );
}
