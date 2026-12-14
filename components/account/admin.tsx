"use client";

import { reloadTo } from "@/lib/auth/client";
import { useState } from "react";
import { btnPrimary, card, CardHead, Note } from "@/components/settings/parts";
import { SegmentedControl } from "@/components/ui/controls";
import type { WorkspaceRow } from "@/lib/server/admin";
import { rulesFor, type Plan } from "@/lib/server/entitlements";

async function post(path: string, body: unknown) {
  const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = (await res.json().catch(() => null)) as { error?: string } | null;
  if (!res.ok) throw new Error(json?.error || `That didn't work (${res.status}).`);
}

/** `plans`: billing is set up (the hosted app). A self-host has no plans, so it lists workspaces without them. */
export function AdminView({ workspaces, claimable, current, plans = true }: { workspaces: WorkspaceRow[]; claimable: boolean; current: string; plans?: boolean }) {
  const [rows, setRows] = useState(workspaces);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <div className="mx-auto max-w-[900px] space-y-[18px]">
      <h1 className="sr-only">Admin</h1>

      {claimable && (
        <section aria-label="Existing data" className={`${card} p-5`}>
          <CardHead title="Existing data" tip="Everything stored before accounts existed: scans, audits, clients, settings and keys. Claiming makes you its owner and switches you to it. It can be claimed once." />
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <p className="text-body font-medium">Not claimed yet.</p>
            <button
              type="button"
              disabled={busy}
              className={`${btnPrimary} ml-auto`}
              onClick={async () => {
                setBusy(true);
                try {
                  await post("/api/admin/claim", {});
                  reloadTo("/");
                } catch (e) {
                  setBusy(false);
                  setNote({ ok: false, text: e instanceof Error ? e.message : "That didn't work." });
                }
              }}
            >
              Claim it
            </button>
          </div>
        </section>
      )}

      <section aria-label="Workspaces" className={`${card} p-5`}>
        <CardHead title="Workspaces" tip={plans ? "Every workspace, newest first. Setting a plan here is for testing until checkout exists." : "Every workspace, newest first."} />
        <ul className="mt-4 divide-y divide-border">
          {rows.map((w) => (
            <li key={w.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
              <div className="min-w-0 flex-1">
                <div className="truncate text-body font-semibold">
                  {w.name}
                  {w.id === current && " (yours)"}
                </div>
                <div className="truncate text-small font-medium text-fg-muted">
                  {w.owner ?? "No owner"} · {w.members} member{w.members === 1 ? "" : "s"}
                  {plans && ` · ${w.scansUsed} free scan${w.scansUsed === 1 ? "" : "s"} used`}
                </div>
              </div>
              {plans && (
                <SegmentedControl<Plan>
                  size="sm"
                  label={`Plan for ${w.name}`}
                  options={[
                    { value: "free", label: "Free" },
                    { value: "pro", label: "Pro" },
                    { value: "lifetime", label: "Lifetime" },
                  ]}
                  value={w.plan}
                  onChange={async (plan) => {
                    setNote(null);
                    try {
                      await post("/api/admin/plan", { orgId: w.id, plan });
                      setRows((all) => all.map((r) => (r.id === w.id ? { ...r, plan } : r)));
                      setNote({ ok: true, text: `${w.name} is now on ${rulesFor(plan).name}.` });
                    } catch (e) {
                      setNote({ ok: false, text: e instanceof Error ? e.message : "That didn't work." });
                    }
                  }}
                />
              )}
            </li>
          ))}
        </ul>
        <div className="mt-2 empty:hidden">{note && <Note ok={note.ok}>{note.text}</Note>}</div>
      </section>
    </div>
  );
}
