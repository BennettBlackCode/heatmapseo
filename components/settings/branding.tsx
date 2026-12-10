"use client";

import { useEffect, useRef, useState } from "react";
import { ImageSquare, Trash } from "@phosphor-icons/react";
import { BrandFooter, BrandMark, brandStyle } from "@/components/branding/brand";
import { ScoreRing } from "@/components/gbp-audit/report";
import { Switch } from "@/components/ui/controls";
import { PanelSkeleton } from "@/components/ui/skeleton";
import { InfoTip } from "@/components/ui/tooltip";
import { invalidateBranding } from "@/lib/branding/client";
import { EMPTY_BRANDING, MAX_FOOTER, MAX_LOGO, MAX_NAME, type Branding } from "@/lib/branding/types";
import { api, btnGhost, btnPrimary, btnQuiet, card, CardHead, input, label, Note, Pill } from "./parts";

/** Fit a picked image into a small PNG (or WebP, if that's what fits), as a data URL. SVGs are kept as they are. */
async function toLogo(file: File): Promise<string> {
  const read = (f: Blob) =>
    new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => reject(new Error("That file couldn't be read."));
      r.readAsDataURL(f);
    });
  if (file.type === "image/svg+xml") {
    const url = await read(file);
    if (url.length > MAX_LOGO) throw new Error("That SVG is too large. Try a simpler file or a PNG.");
    return url;
  }
  const src = await read(file);
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => reject(new Error("That file isn't an image this browser can open."));
    i.src = src;
  });
  const scale = Math.min(1, 480 / img.naturalWidth, 160 / img.naturalHeight);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
  for (const [type, q] of [["image/png", undefined], ["image/webp", 0.92], ["image/webp", 0.8]] as const) {
    const url = canvas.toDataURL(type, q);
    if (url.startsWith(`data:${type}`) && url.length <= MAX_LOGO) return url;
  }
  throw new Error("That image is too detailed to keep small. Try a simpler logo.");
}

function Field({ name, tip, children }: { name: string; tip?: React.ReactNode; children: React.ReactNode }) {
  return (
    <label className="grid min-w-0 gap-1.5">
      <span className={`${label} flex items-center gap-0.5`}>
        {name}
        {tip && <InfoTip label={name}>{tip}</InfoTip>}
      </span>
      {children}
    </label>
  );
}

/** How a shared page will look: the header mark, a score, an accent and the footer. */
function Preview({ b: draft }: { b: Branding }) {
  // The draft as typed: only a complete colour is applied.
  const b = { ...draft, color: /^#[0-9a-f]{6}$/i.test(draft.color ?? "") ? draft.color : null };
  return (
    <div className="self-start rounded-inset bg-surface-2 p-3" aria-label="Preview">
      <div className="rounded-[12px] border border-border bg-bg p-4" style={brandStyle(b)}>
        <div className="flex min-h-7 items-center">
          <BrandMark branding={b} />
        </div>
        <div className="mt-4 text-title font-semibold">Riverside Plumbing</div>
        <div className="mt-3 flex items-center gap-4 rounded-[12px] border border-border bg-surface p-3">
          <ScoreRing score={72} size={64} stroke={10} />
          <div className="min-w-0">
            <div className="text-small font-semibold">Local Visibility</div>
            <span className="mt-1 inline-flex h-6 items-center rounded-full bg-accent-soft px-2 text-caption font-medium text-accent">High impact</span>
          </div>
        </div>
        <BrandFooter branding={b} className="mt-4" />
      </div>
    </div>
  );
}

/** Settings → Whitelabel: what clients see on share links, the prospect report and PNG exports. */
export function BrandingCard() {
  const [saved, setSaved] = useState<Branding | null>(null);
  const [draft, setDraft] = useState<Branding>(EMPTY_BRANDING);
  const [storage, setStorage] = useState(true);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let alive = true;
    api<{ branding: Branding; storage: boolean }>("/branding")
      .then((r) => {
        if (!alive) return;
        setSaved(r.branding);
        setDraft(r.branding);
        setStorage(r.storage);
      })
      .catch((e) => alive && setNote({ ok: false, text: e instanceof Error ? e.message : "Branding couldn't be loaded." }));
    return () => {
      alive = false;
    };
  }, []);

  if (!saved && !note) return <PanelSkeleton height={520} lines={6} />;

  const set = (patch: Partial<Branding>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setNote(null);
  };
  const changed = JSON.stringify(draft) !== JSON.stringify(saved);

  const save = async () => {
    setBusy(true);
    setNote(null);
    try {
      const r = await api<{ branding: Branding }>("/branding", "PUT", draft);
      setSaved(r.branding);
      setDraft(r.branding);
      invalidateBranding();
      setNote({ ok: true, text: "Saved. Share links show it from now on." });
    } catch (e) {
      setNote({ ok: false, text: e instanceof Error ? e.message : "That didn't work." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="Branding" className={`${card} p-5`}>
      <CardHead
        title="Branding"
        tipWidth={300}
        tip="Your agency's look on everything a client sees: share links for scans, audits and prospect reports, embedded reports, and PNG exports. Leave it empty to show HeatmapSEO."
        right={!storage && <Pill tone="warn">Needs a database</Pill>}
      />

      <div className="mt-5 grid gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <form
          className="grid content-start gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (changed && !busy) void save();
          }}
        >
          <Field name="Agency name">
            <input value={draft.name ?? ""} maxLength={MAX_NAME} disabled={!storage} onChange={(e) => set({ name: e.target.value || null })} placeholder="Northside Marketing" className={input} />
          </Field>

          <div className="grid gap-1.5">
            <span className={`${label} flex items-center gap-0.5`}>
              Logo
              <InfoTip label="the logo">Shown at the top of shared pages and on PNG exports, in place of the name. It is shrunk to a small image and kept in your database.</InfoTip>
            </span>
            <div className="flex items-center gap-2">
              <div className="grid h-10 min-w-0 flex-1 place-items-start content-center rounded-[12px] border border-border-strong bg-surface-2 px-3">
                {draft.logo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={draft.logo} alt="Logo" className="h-6 w-auto max-w-full object-contain" />
                ) : (
                  <ImageSquare weight="bold" className="size-5 text-icon" />
                )}
              </div>
              <input
                ref={file}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
                className="hidden"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (!f) return;
                  try {
                    set({ logo: await toLogo(f) });
                  } catch (err) {
                    setNote({ ok: false, text: err instanceof Error ? err.message : "That image couldn't be used." });
                  }
                }}
              />
              <button type="button" disabled={!storage} onClick={() => file.current?.click()} className={btnGhost}>
                Upload
              </button>
              {draft.logo && (
                <button type="button" aria-label="Remove logo" title="Remove logo" onClick={() => set({ logo: null })} className={`grid size-9 shrink-0 place-items-center rounded-full hover:bg-hover`}>
                  <Trash weight="bold" className="size-4" />
                </button>
              )}
            </div>
          </div>

          <div className="grid gap-1.5">
            <span className={`${label} flex items-center gap-0.5`}>
              Brand colour
              <InfoTip label="the brand colour">Used for highlights on shared pages: badges, the impact tags and your initial when there is no logo. Rank colours on the maps stay the same.</InfoTip>
            </span>
            <div className="flex items-center gap-2">
              <input type="color" aria-label="Pick a brand colour" disabled={!storage} value={draft.color ?? "#3d5afe"} onChange={(e) => set({ color: e.target.value })} className="h-10 w-12 shrink-0 cursor-pointer rounded-[12px] border border-border-strong bg-surface p-1" />
              <input aria-label="Brand colour hex" value={draft.color ?? ""} disabled={!storage} onChange={(e) => set({ color: e.target.value.trim() || null })} placeholder="#ff5a1f" className={`${input} font-mono`} />
              {draft.color && (
                <button type="button" onClick={() => set({ color: null })} className={btnQuiet}>
                  Reset
                </button>
              )}
            </div>
          </div>

          <Field name="Footer text">
            <input value={draft.footerText ?? ""} maxLength={MAX_FOOTER} disabled={!storage} onChange={(e) => set({ footerText: e.target.value || null })} placeholder="Prepared by Northside Marketing" className={input} />
          </Field>
          <Field name="Footer link">
            <input value={draft.footerUrl ?? ""} inputMode="url" disabled={!storage} onChange={(e) => set({ footerUrl: e.target.value || null })} placeholder="northside.agency" className={input} />
          </Field>

          <div className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-0.5 text-small font-semibold">
              Hide HeatmapSEO branding
              <InfoTip label="hiding HeatmapSEO branding">Leaves the HeatmapSEO mark and &quot;Made with HeatmapSEO&quot; off shared pages and exports.</InfoTip>
            </span>
            <Switch label="Hide HeatmapSEO branding" checked={draft.hideBranding} disabled={!storage} onChange={(v) => set({ hideBranding: v })} />
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-border pt-4">
            {changed && (
              <button type="button" onClick={() => saved && setDraft(saved)} className={btnQuiet}>
                Discard
              </button>
            )}
            <button type="submit" disabled={!changed || busy || !storage} className={btnPrimary}>
              {busy ? "Saving…" : "Save"}
            </button>
          </div>
          <div className="empty:hidden">{note && <Note ok={note.ok}>{note.text}</Note>}</div>
        </form>

        <Preview b={draft} />
      </div>
    </section>
  );
}
