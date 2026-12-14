"use client";

import { useCallback, useEffect, useState } from "react";
import { useWorkspace } from "@/components/account/workspace";
import { SelectMenu } from "@/components/ui/controls";
import { authClient, authError } from "@/lib/auth/client";
import { btnDanger, btnPrimary, card, CardHead, input, Note, Pill } from "./parts";
import { LockedCard } from "./plan";

type Role = "owner" | "admin" | "member";

interface Member {
  id: string;
  role: string;
  user: { id: string; name: string; email: string };
}

interface Invite {
  id: string;
  email: string;
  role: string | null;
  status: string;
  expiresAt: string | Date;
}

const ROLE_LABEL: Record<Role, string> = { owner: "Owner", admin: "Admin", member: "Member" };
const roleOf = (r: string | null): Role => (r?.includes("owner") ? "owner" : r?.includes("admin") ? "admin" : "member");
const ROLE_OPTIONS = [
  { value: "member" as const, label: "Member", sub: "Runs tools and sees everything" },
  { value: "admin" as const, label: "Admin", sub: "Also manages keys, spend and people" },
];

/** Settings → Team: who is in the workspace, who is invited, and room for how many more. */
export function Team() {
  const ws = useWorkspace();
  const [members, setMembers] = useState<Member[] | null>(null);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"member" | "admin">("member");
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    const [m, i] = await Promise.all([authClient.organization.listMembers(), authClient.organization.listInvitations()]);
    if (m.error) setNote({ ok: false, text: authError(m.error) });
    setMembers(((m.data as { members?: Member[] } | null)?.members ?? []) as Member[]);
    setInvites(((i.data ?? []) as Invite[]).filter((v) => v.status === "pending" && new Date(v.expiresAt).getTime() > Date.now()));
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  if (!ws) return null;
  // seats is null on a self-host, which has no plans and so no seat limit.
  if (ws.seats !== null && ws.seats <= 1) return <LockedCard feature="team" />;
  const manager = ws.role === "owner" || ws.role === "admin";
  const used = (members?.length ?? 0) + invites.length;
  const full = ws.seats !== null && used >= ws.seats;

  const act = async (key: string, run: () => Promise<{ error: { message?: string; status?: number } | null }>, done: string) => {
    setBusy(key);
    setNote(null);
    const { error } = await run();
    setBusy(null);
    setNote(error ? { ok: false, text: authError(error) } : { ok: true, text: done });
    await load();
  };

  return (
    <section aria-label="Team" className={`${card} p-5`}>
      <CardHead
        title="Team"
        tip={`Everyone here shares the workspace: its scans, clients, reports, keys and spend. Owners and admins manage keys, spend and people.${ws.seats === null ? "" : " Pending invitations hold a seat until they're accepted or cancelled."}`}
        right={ws.seats === null ? undefined : <Pill tone={full ? "warn" : "plain"}>{`${used} of ${ws.seats} seats`}</Pill>}
      />

      <ul className="mt-4 divide-y divide-border">
        {(members ?? []).map((m) => {
          const r = roleOf(m.role);
          const me = m.user.id === ws.user.id;
          return (
            <li key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
              <div className="min-w-0 flex-1">
                <div className="truncate text-body font-semibold">
                  {m.user.name || m.user.email}
                  {me && " (you)"}
                </div>
                <div className="truncate text-small font-medium text-fg-muted">{m.user.email}</div>
              </div>
              {manager && !me && r !== "owner" ? (
                <SelectMenu label="Role" options={ROLE_OPTIONS} value={r === "admin" ? "admin" : "member"} align="end" onChange={(next) => void act(`role:${m.id}`, () => authClient.organization.updateMemberRole({ memberId: m.id, role: next }), "Role changed.")} />
              ) : (
                <span className="text-small font-medium">{ROLE_LABEL[r]}</span>
              )}
              {manager && !me && r !== "owner" && (
                <button type="button" disabled={!!busy} className={btnDanger} onClick={() => void act(`rm:${m.id}`, () => authClient.organization.removeMember({ memberIdOrEmail: m.id }), "Removed.")}>
                  Remove
                </button>
              )}
            </li>
          );
        })}
        {invites.map((v) => (
          <li key={v.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
            <div className="min-w-0 flex-1">
              <div className="truncate text-body font-semibold">{v.email}</div>
              <div className="truncate text-small font-medium text-fg-muted">Invited · {ROLE_LABEL[roleOf(v.role)]}</div>
            </div>
            {manager && (
              <button type="button" disabled={!!busy} className={btnDanger} onClick={() => void act(`cancel:${v.id}`, () => authClient.organization.cancelInvitation({ invitationId: v.id }), "Invitation cancelled.")}>
                Cancel
              </button>
            )}
          </li>
        ))}
      </ul>

      {manager && (
        <form
          className="mt-4 flex flex-wrap items-center gap-2 border-t border-border pt-4"
          onSubmit={(e) => {
            e.preventDefault();
            const to = email.trim();
            if (!to) return;
            void act("invite", async () => {
              const res = await authClient.organization.inviteMember({ email: to, role });
              if (!res.error) setEmail("");
              return res;
            }, `Invitation sent to ${to}.`);
          }}
        >
          <input type="email" required placeholder="name@agency.com" aria-label="Email to invite" value={email} onChange={(e) => setEmail(e.target.value)} disabled={full} className={`${input} min-w-[200px] flex-1`} />
          <SelectMenu label="Role" options={ROLE_OPTIONS} value={role} onChange={setRole} />
          <button type="submit" disabled={full || !!busy} className={btnPrimary}>
            {busy === "invite" ? "Sending…" : "Invite"}
          </button>
        </form>
      )}
      <div className="mt-2 empty:hidden">{note ? <Note ok={note.ok}>{note.text}</Note> : full && manager ? <Note>All seats are taken.</Note> : null}</div>
    </section>
  );
}
