"use client";

import { useEffect, useState } from "react";
import { SelectMenu, Switch } from "@/components/ui/controls";
import { PanelSkeleton } from "@/components/ui/skeleton";
import type { EmailPrefs } from "@/app/api/settings/emails/route";
import { api, card, CardHead, Note } from "./parts";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const browserTz = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
};

/** Settings → Emails: the weekly portfolio update (on, which day) and, on the hosted app, product tips. Saved as you change them. */
export function EmailsCard() {
  const [prefs, setPrefs] = useState<EmailPrefs | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    let alive = true;
    api<EmailPrefs>("/emails")
      .then((p) => alive && setPrefs(p))
      .catch((e) => alive && setNote({ ok: false, text: e instanceof Error ? e.message : "Email settings couldn't be loaded." }));
    return () => {
      alive = false;
    };
  }, []);

  if (!prefs) return note ? <p className={`${card} p-5 text-small font-medium`}>{note.text}</p> : <PanelSkeleton height={168} lines={3} />;

  const save = async (patch: Partial<EmailPrefs>) => {
    const next = { ...prefs, ...patch, tz: browserTz() ?? prefs.tz };
    setPrefs(next);
    setNote(null);
    try {
      await api("/emails", "PUT", next);
      setNote({ ok: true, text: "Saved." });
    } catch (e) {
      setNote({ ok: false, text: e instanceof Error ? e.message : "That didn't save. Try again." });
    }
  };

  return (
    <>
      <section aria-label="Weekly portfolio update" className={`${card} p-5`}>
        <CardHead title="Weekly portfolio update" tip="One email a week with every client: their average rank now, how it moved since the scan before, and the keyword that moved most. It only goes out when there's something to report." right={<Switch checked={prefs.weekly} onChange={(weekly) => save({ weekly })} label="Weekly portfolio update" />} />
        <p className="mt-3 text-body font-medium text-fg-muted">How each client did, in your inbox.</p>
        {prefs.weekly && (
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <span className="text-small font-semibold">Send it on</span>
            <SelectMenu label="Day" value={String(prefs.weeklyDay)} onChange={(d) => save({ weeklyDay: Number(d) })} options={DAYS.map((label, i) => ({ value: String(i), label }))} />
            <span className="text-small font-medium text-fg-muted">around 8am, {(browserTz() ?? prefs.tz).replace(/_/g, " ")}</span>
          </div>
        )}
      </section>

      {prefs.hosted && (
        <section aria-label="Tips" className={`${card} p-5`}>
          <CardHead title="Tips" tip="A few short emails in your first two weeks: how to run a scan, read a heatmap and share it with a client." right={<Switch checked={prefs.tips} onChange={(tips) => save({ tips })} label="Tips" />} />
          <p className="mt-3 text-body font-medium text-fg-muted">Getting-started tips for new accounts.</p>
        </section>
      )}

      <p className="px-1 text-small font-medium text-fg-subtle">{prefs.hosted ? "Account and billing emails, like password resets and receipts, always come through." : "Account emails, like password resets, always come through."}</p>
      <Note ok={note?.ok}>{note?.text}</Note>
    </>
  );
}
