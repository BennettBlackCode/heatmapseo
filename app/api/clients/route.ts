import { addClientWithPortal, portalLinks } from "@/lib/server/client-api";
import { ClientInputError, listClients } from "@/lib/server/clients";
import { getClientDb, NO_CLIENTS_DB } from "@/lib/server/clients-db";
import { json } from "@/lib/server/db";
import { apiWorkspace } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

/** Every client, by name, each with `portal: { on, url }`. 501 without the clients table: the browser keeps them itself then. */
export async function GET(request: Request) {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const db = await getClientDb();
  if (!db) return json({ error: NO_CLIENTS_DB }, 501);
  const [clients, links] = await Promise.all([listClients(db, ws.id), portalLinks(db, ws.id, new URL(request.url).origin)]);
  return json({ clients: clients.map((c) => ({ ...c, portal: links.get(c.id) ?? { on: false, url: null } })) });
}

/**
 * Add a business as a client: `{ business, label?, note? }`. Answers `{ client, portal }`: a new
 * client's portal is on, and `portal.url` is the link to send them. Adding an existing client
 * refreshes its business snapshot and leaves its portal as it was.
 */
export async function POST(request: Request) {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const db = await getClientDb();
  if (!db) return json({ error: NO_CLIENTS_DB }, 501);
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return json({ error: "Body must be JSON" }, 400);
  }
  try {
    const { client, created, portal } = await addClientWithPortal(db, ws.id, body ?? {}, new URL(request.url).origin);
    return json({ client, portal }, created ? 201 : 200);
  } catch (e) {
    if (e instanceof ClientInputError) return json({ error: e.message }, 400);
    throw e;
  }
}
