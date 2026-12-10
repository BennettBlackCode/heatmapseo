import { getDb, type D1 } from "./db";
import { hasProspects } from "./prospects";

let ready = false;

export const NO_PROSPECTS_DB = "Prospect reports need server storage: a D1 database with migration 0009 applied. Run: wrangler d1 migrations apply DB";

/** The database, when it also has the prospects table (migration 0009). Null otherwise. */
export async function getProspectDb(): Promise<D1 | null> {
  const db = await getDb();
  if (!db) return null;
  if (!ready) {
    if (!(await hasProspects(db))) {
      console.warn("[prospects] The prospects table is missing. Run: wrangler d1 migrations apply DB");
      return null;
    }
    ready = true;
  }
  return db;
}
