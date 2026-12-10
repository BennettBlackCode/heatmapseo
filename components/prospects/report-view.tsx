"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowSquareOut, Check, LinkSimple, Plus, Trash } from "@phosphor-icons/react";
import { BrandFooter, BrandingProvider } from "@/components/branding/brand";
import { useSavedBranding } from "@/lib/branding/client";
import { btnGhost, btnIcon, btnPrimary, clientHref } from "@/components/clients/parts";
import { ShareLinkDialog } from "@/components/geogrid/share-dialog";
import { DemoBadge } from "@/components/ui/controls";
import { ReportSkeleton } from "@/components/ui/skeleton";
import { clientStore, useClients } from "@/lib/clients/store";
import { collectNow, loadBundle, removeProspect } from "@/lib/prospects/client";
import type { ProspectBundle } from "@/tools/prospects/types";
import { Crumb } from "./parts";
import { ProspectReport } from "./report";

/** How often to look for queued results while a scan is still coming in. */
const POLL_MS = 8000;

function AddClientButton({ bundle }: { bundle: ProspectBundle }) {
  const { clients, loaded } = useClients();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const b = bundle.prospect.business;
  if (loaded && clients.some((c) => c.id === b.id)) {
    return (
      <Link href={clientHref(b.id)} className={btnGhost}>
        <Check weight="bold" className="size-4" /> Client
      </Link>
    );
  }
  return (
    <button
      type="button"
      disabled={busy || !loaded}
      title={error ?? undefined}
      onClick={async () => {
        setBusy(true);
        setError(null);
        try {
          await clientStore.add(b, { label: "Prospect" });
        } catch (e) {
          setError(e instanceof Error ? e.message : "Couldn't add that client.");
        } finally {
          setBusy(false);
        }
      }}
      className={btnPrimary}
    >
      <Plus weight="bold" className="size-4" /> {busy ? "Adding…" : "Add as client"}
    </button>
  );
}

function DeleteButton({ id }: { id: string }) {
  const router = useRouter();
  const [confirm, setConfirm] = useState(false);
  return (
    <button
      type="button"
      onBlur={() => setConfirm(false)}
      onClick={async () => {
        if (!confirm) return setConfirm(true);
        await removeProspect(id).catch(() => undefined);
        router.push("/tools/prospects");
      }}
      aria-label={confirm ? "Click again to delete this report" : "Delete report"}
      title={confirm ? undefined : "Delete report"}
      className={confirm ? `${btnGhost} text-bad` : btnIcon}
    >
      <Trash weight="bold" className="size-4" />
      {confirm && "Delete?"}
    </button>
  );
}

export function ProspectView({ id }: { id: string }) {
  const [bundle, setBundle] = useState<ProspectBundle | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const branding = useSavedBranding();

  const waiting = !!bundle && bundle.scans.some((s) => s.status === "running");
  useEffect(() => {
    let alive = true;
    let timer: number | undefined;
    const tick = async (collect: boolean) => {
      if (collect) await collectNow();
      try {
        const next = await loadBundle(id);
        if (!alive) return;
        setBundle(next);
        if (next.scans.some((s) => s.status === "running")) timer = window.setTimeout(() => void tick(true), POLL_MS);
      } catch (e) {
        if (alive) setFailed(e instanceof Error ? e.message : "This report couldn't be loaded.");
      }
    };
    void tick(false);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [id]);

  if (failed) return <p className="rounded-card border border-border bg-surface p-5 text-small font-medium">{failed}</p>;
  if (!bundle || !branding) return <ReportSkeleton split="lg:grid-cols-1" />;

  const token = bundle.prospect.shareToken ?? null;
  const header = (
    <div className="flex flex-wrap items-center gap-2.5">
      <Crumb page={bundle.prospect.business.name} />
      {bundle.prospect.provider === "mock" && <DemoBadge />}
      {waiting && <span className="inline-flex h-7 items-center rounded-full bg-accent-soft px-2.5 text-caption font-medium text-accent">Collecting results</span>}
      <div className="flex-1" />
      {token && (
        <a href={`/share/${token}`} target="_blank" rel="noreferrer" aria-label="Open the shared page" title="Open the shared page" className={btnIcon}>
          <ArrowSquareOut weight="bold" className="size-4" />
        </a>
      )}
      <button type="button" onClick={() => setSharing(true)} className={btnGhost}>
        <LinkSimple weight="bold" className="size-4" /> Share
      </button>
      <AddClientButton bundle={bundle} />
      <DeleteButton id={id} />
    </div>
  );

  return (
    <BrandingProvider value={branding}>
      <ProspectReport bundle={bundle} header={header} footer={<BrandFooter />} />
      {sharing && (
        <ShareLinkDialog token={token} endpoint={`/api/prospects/${encodeURIComponent(id)}/share`} onToken={(t) => setBundle((cur) => (cur ? { ...cur, prospect: { ...cur.prospect, shareToken: t } } : cur))} onClose={() => setSharing(false)}>
          A read-only page of this report, in your branding: the score, the next moves, the heatmaps and the competitors. No login, and it never shows what it cost or your other work. Anyone with the link can open it until you turn it off.
        </ShareLinkDialog>
      )}
    </BrandingProvider>
  );
}
