import { CLIENT_ID } from "@/lib/clients/types";
import { PortalInputError } from "@/lib/clients/portal";
import { getClient } from "@/lib/server/clients";
import { getClientDb, NO_CLIENTS_DB } from "@/lib/server/clients-db";
import { changePortal, clientPortal } from "@/lib/server/client-api";
import { json } from "@/lib/server/db";
import { apiWorkspace } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

type Ctx = RouteContext<"/api/clients/[id]/portal">;

/** The workspace, the database and the client, or the response that says why not. */
async function setup(ctx: Ctx) {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const db = await getClientDb();
  if (!db) return json({ error: NO_CLIENTS_DB }, 501);
  const { id } = await ctx.params;
  if (!CLIENT_ID.test(id) || !(await getClient(db, ws.id, id))) return json({ error: "Not found" }, 404);
  return { ws, db, id };
}

/** The client's portal: `{ on, url, settings, keywords }`. */
export async function GET(request: Request, ctx: Ctx) {
  const s = await setup(ctx);
  if (s instanceof Response) return s;
  return json(await clientPortal(s.db, s.ws.id, s.id, new URL(request.url).origin));
}

/**
 * Change the portal: `{ on?, sections?: { heatmaps?, trend?, audit?, reviews?, citations?, ai?, rivals? },
 * hiddenKeywords?, past?, pdf?, newLink? }`. Fields left out stay as they are. `newLink: true` gives the
 * portal a new address; the old one stops working.
 */
export async function PATCH(request: Request, ctx: Ctx) {
  const s = await setup(ctx);
  if (s instanceof Response) return s;
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Send the settings as a JSON object." }, 400);
  try {
    return json(await changePortal(s.db, s.ws.id, s.id, body as Record<string, unknown>, new URL(request.url).origin));
  } catch (e) {
    if (e instanceof PortalInputError) return json({ error: e.message }, 400);
    throw e;
  }
}

/** "Make a new link": a new address at once. The old one stops working. */
export async function POST(request: Request, ctx: Ctx) {
  const s = await setup(ctx);
  if (s instanceof Response) return s;
  return json(await changePortal(s.db, s.ws.id, s.id, { newLink: true }, new URL(request.url).origin));
}
