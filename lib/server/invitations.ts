/**
 * What an invitation link shows before it is accepted: the workspace, who sent
 * it and to which address. The id is an unguessable token from the email, so
 * this is readable without signing in. No Next.js imports.
 */
import type { D1 } from "./d1";

export interface InvitationView {
  id: string;
  email: string;
  workspace: string;
  inviter: string;
  /** "pending" and not past its expiry. */
  open: boolean;
}

export async function invitationView(db: D1, id: string, now = new Date()): Promise<InvitationView | null> {
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(id)) return null;
  const row = await db
    .prepare(
      `SELECT i.id, i.email, i.status, i."expiresAt" AS expires, o.name AS workspace, COALESCE(NULLIF(u.name, ''), u.email) AS inviter
       FROM invitation i JOIN organization o ON o.id = i."organizationId" JOIN "user" u ON u.id = i."inviterId" WHERE i.id = ?1`,
    )
    .bind(id)
    .first<{ id: string; email: string; status: string; expires: string; workspace: string; inviter: string }>();
  if (!row) return null;
  return { id: row.id, email: row.email, workspace: row.workspace, inviter: row.inviter, open: row.status === "pending" && row.expires > now.toISOString() };
}
