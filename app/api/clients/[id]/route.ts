import { CLIENT_ID } from "@/lib/clients/types";
import { clientPortal } from "@/lib/server/client-api";
import { ClientInputError, deleteClient, getClient, updateClient } from "@/lib/server/clients";
import { getClientDb, NO_CLIENTS_DB } from "@/lib/server/clients-db";
import { json } from "@/lib/server/db";
import { apiWorkspace } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

type Ctx = RouteContext<"/api/clients/[id]">;

/** The id is a business id, which may hold ":" and other characters: callers encode it, and it arrives decoded. */
async function idOf(ctx: Ctx) {
  const { id } = await ctx.params;
  return CLIENT_ID.test(id) ? id : null;
}

/** The client and its portal: `{ client, portal: { on, url, settings, keywords } }`. */
export async function GET(request: Request, ctx: Ctx) {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const db = await getClientDb();
  if (!db) return json({ error: NO_CLIENTS_DB }, 501);
  const id = await idOf(ctx);
  const client = id ? await getClient(db, ws.id, id) : null;
  return client ? json({ client, portal: await clientPortal(db, ws.id, client.id, new URL(request.url).origin) }) : json({ error: "Not found" }, 404);
}

/** Change `label`, `note` (null or "" clears them) or refresh `business`. */
export async function PATCH(request: Request, ctx: Ctx) {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const db = await getClientDb();
  if (!db) return json({ error: NO_CLIENTS_DB }, 501);
  const id = await idOf(ctx);
  if (!id) return json({ error: "Not found" }, 404);
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return json({ error: "Body must be JSON" }, 400);
  }
  try {
    const client = await updateClient(db, ws.id, id, body ?? {});
    return client ? json({ client }) : json({ error: "Not found" }, 404);
  } catch (e) {
    if (e instanceof ClientInputError) return json({ error: e.message }, 400);
    throw e;
  }
}

/** Removes the client. Its scans, audits and checks are kept. */
export async function DELETE(_req: Request, ctx: Ctx) {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const db = await getClientDb();
  if (!db) return json({ error: NO_CLIENTS_DB }, 501);
  const id = await idOf(ctx);
  if (id) await deleteClient(db, ws.id, id);
  return json({ ok: true });
}
