// An in-memory stand-in for Cloudflare D1, on Node's built-in SQLite, with the
// real migrations applied. Enough of the D1 surface for lib/server: prepare,
// bind, first, all, run and a transactional batch.
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const MIGRATIONS = new URL("../migrations/", import.meta.url);

/** @returns {import("../lib/server/d1").D1 & { raw: DatabaseSync }} */
export function memoryDb() {
  const raw = new DatabaseSync(":memory:");
  for (const file of readdirSync(MIGRATIONS).sort()) raw.exec(readFileSync(new URL(file, MIGRATIONS), "utf8"));

  const statement = (sql, values = []) => ({
    sql,
    values,
    bind: (...next) => statement(sql, next),
    async first() {
      return raw.prepare(sql).all(...values)[0] ?? null;
    },
    async all() {
      return { results: raw.prepare(sql).all(...values) };
    },
    async run() {
      const info = raw.prepare(sql).run(...values);
      return { meta: { changes: Number(info.changes) } };
    },
  });

  return {
    raw,
    prepare: (sql) => statement(sql),
    async batch(statements) {
      raw.exec("BEGIN");
      try {
        const out = statements.map((s) => raw.prepare(s.sql).all(...s.values));
        raw.exec("COMMIT");
        return out;
      } catch (error) {
        raw.exec("ROLLBACK");
        throw error;
      }
    },
  };
}

/** A raw SQLite database with the migrations before `before` applied, and a way to apply the rest one by one. */
export function migratedBefore(before) {
  const raw = new DatabaseSync(":memory:");
  const files = readdirSync(MIGRATIONS).sort();
  for (const file of files.filter((f) => f < before)) raw.exec(readFileSync(new URL(file, MIGRATIONS), "utf8"));
  return { raw, apply: (file) => raw.exec(readFileSync(new URL(file, MIGRATIONS), "utf8")) };
}
