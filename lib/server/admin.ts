/**
 * Admin-only reads for /admin: every workspace with its plan, free scans used,
 * members and owner. Admins are listed by email in ADMIN_EMAILS. No Next.js imports.
 */
import type { D1 } from "./d1";
import { toPlan, type Plan } from "./entitlements";

export interface WorkspaceRow {
  id: string;
  name: string;
  plan: Plan;
  scansUsed: number;
  members: number;
  owner: string | null;
  createdAt: string;
}

export async function listWorkspaces(db: D1, limit = 500): Promise<WorkspaceRow[]> {
  const { results } = await db
    .prepare(
      `SELECT o.id, o.name, o.plan, o.scans_used, o."createdAt" AS created,
              (SELECT COUNT(*) FROM member m WHERE m."organizationId" = o.id) AS members,
              (SELECT u.email FROM member m JOIN "user" u ON u.id = m."userId" WHERE m."organizationId" = o.id AND m.role LIKE '%owner%' ORDER BY m."createdAt" LIMIT 1) AS owner
       FROM organization o ORDER BY o."createdAt" DESC LIMIT ?1`,
    )
    .bind(limit)
    .all<{ id: string; name: string; plan: string; scans_used: number; created: string; members: number; owner: string | null }>();
  return results.map((r) => ({ id: r.id, name: r.name, plan: toPlan(r.plan), scansUsed: r.scans_used, members: r.members, owner: r.owner, createdAt: r.created }));
}
