import Database from "better-sqlite3";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { SCHEMA_SQL } from "./schema";
import { migrate, seedDemoStores } from "./migrations";
import { seed } from "./seed";

type GlobalWithDb = typeof globalThis & { __dropshipDb?: Database.Database };

export function resolveDbPath(): string {
  // A production build must never write the runtime database. Static analysis during
  // `next build` can open the database, and a file left behind in the app directory ships
  // with the deploy: every boot then finds a database already present, skips the MongoDB
  // restore, and seeds fresh demo data over the merchant's real one. Building against a
  // throwaway path keeps the deploy free of a stray database file.
  if (process.env.NEXT_PHASE === "phase-production-build") {
    return path.join(os.tmpdir(), `dropship-build-${process.pid}.db`);
  }
  const configured = process.env.DATABASE_PATH?.trim();
  if (configured) return path.isAbsolute(configured) ? configured : `${process.cwd()}/${configured}`;
  return `${process.cwd()}/data/dropship.db`;
}

function open(): Database.Database {
  const file = resolveDbPath();
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const database = new Database(file);
    database.pragma("journal_mode = WAL");
    database.pragma("foreign_keys = ON");
    database.pragma("busy_timeout = 5000");
    database.exec(SCHEMA_SQL);
    // CREATE TABLE IF NOT EXISTS never adds a column to a table that already exists, so
    // anything new on products/orders/carts needs an explicit, guarded ALTER.
    migrate(database);
    // A production build must not seed: it would write a random owner password into the
    // database before the runtime environment (ADMIN_PASSWORD) is available.
    if (process.env.NEXT_PHASE !== "phase-production-build") {
      seed(database);
      // Demo storefronts need the catalogue to exist, so they are created after seeding.
      seedDemoStores(database);
    }
    return database;
  } catch (error) {
    // Turn an unusable data directory or corrupt file into one actionable line instead of
    // an unexplained 500 on every request.
    console.error("Database could not be opened", { path: file, error });
    throw error;
  }
}

/** Shared SQLite handle. Reused across hot reloads in development. */
export function db(): Database.Database {
  const g = globalThis as GlobalWithDb;
  if (!g.__dropshipDb) g.__dropshipDb = open();
  return g.__dropshipDb;
}

/**
 * Close the shared handle. Used when the database file is about to be replaced, because
 * SQLite will keep serving the old inode otherwise on some platforms.
 */
export function closeDb(): void {
  const g = globalThis as GlobalWithDb;
  if (!g.__dropshipDb) return;
  try {
    g.__dropshipDb.close();
  } finally {
    delete g.__dropshipDb;
  }
}

/** Run a set of statements atomically. */
export function transaction<T>(fn: (database: Database.Database) => T): T {
  const database = db();
  const wrapped = database.transaction(fn);
  return wrapped(database);
}
