import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { SCHEMA_SQL } from "./schema";
import { seed } from "./seed";

type GlobalWithDb = typeof globalThis & { __dropshipDb?: Database.Database };

function resolveDbPath(): string {
  const configured = process.env.DATABASE_PATH?.trim();
  if (configured) return path.isAbsolute(configured) ? configured : `${process.cwd()}/${configured}`;
  return `${process.cwd()}/data/dropship.db`;
}

function open(): Database.Database {
  const file = resolveDbPath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const database = new Database(file);
  database.pragma("journal_mode = WAL");
  database.pragma("foreign_keys = ON");
  database.pragma("busy_timeout = 5000");
  database.exec(SCHEMA_SQL);
  seed(database);
  return database;
}

/** Shared SQLite handle. Reused across hot reloads in development. */
export function db(): Database.Database {
  const g = globalThis as GlobalWithDb;
  if (!g.__dropshipDb) g.__dropshipDb = open();
  return g.__dropshipDb;
}

/** Run a set of statements atomically. */
export function transaction<T>(fn: (database: Database.Database) => T): T {
  const database = db();
  const wrapped = database.transaction(fn);
  return wrapped(database);
}
