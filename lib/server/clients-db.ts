import { getDb, type D1 } from "./db";

let ready = false;

export const NO_CLIENTS_DB = "Clients are kept in this browser: the database has no clients table. Run: wrangler d1 migrations apply DB";

/**
 * The database, when it also has the clients table (migration 0006). Null
 * otherwise: the browser then keeps clients in localStorage, so a missing
 * table never breaks the page.
 */
export async function getClientDb(): Promise<D1 | null> {
  const db = await getDb();
  if (!db) return null;
  if (!ready) {
    try {
      await db.prepare("SELECT 1 FROM clients LIMIT 1").first();
      ready = true;
    } catch {
      console.warn("[clients] The clients table is missing. Run: wrangler d1 migrations apply DB");
      return null;
    }
  }
  return db;
}
