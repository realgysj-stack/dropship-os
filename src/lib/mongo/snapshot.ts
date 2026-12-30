import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { closeDb, db, resolveDbPath } from "../db";

/**
 * Database snapshots.
 *
 * SQLite stays the runtime store because every query in the app is synchronous. MongoDB
 * holds the durable copy: a full, consistent snapshot of the SQLite file plus enough
 * metadata to tell one from another. On boot an empty container restores the newest
 * snapshot before the first request opens the database.
 *
 * The storage side is an interface so the round trip can be tested without a live cluster.
 */

export type SnapshotMeta = {
  id: string;
  takenAt: string;
  bytes: number;
  sha256: string;
  reason: string;
};

export type SnapshotStore = {
  put(data: Buffer, meta: Omit<SnapshotMeta, "id">): Promise<string>;
  latest(): Promise<SnapshotMeta | null>;
  get(id: string): Promise<Buffer | null>;
  list(limit: number): Promise<SnapshotMeta[]>;
  prune(keep: number): Promise<number>;
};

export type TakeResult =
  | { status: "stored"; meta: SnapshotMeta }
  | { status: "unchanged"; meta: SnapshotMeta }
  | { status: "empty" };

export type RestoreResult =
  | { status: "restored"; meta: SnapshotMeta }
  | { status: "empty" }
  | { status: "skipped"; reason: string };

const SQLITE_HEADER = "SQLite format 3\u0000";
/** How many snapshots to keep. Older ones are pruned after a successful upload. */
export const KEEP_SNAPSHOTS = 20;

function sha256(data: Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

export function isSqliteFile(data: Buffer): boolean {
  return data.length > SQLITE_HEADER.length && data.subarray(0, SQLITE_HEADER.length).toString("utf8") === SQLITE_HEADER;
}

/**
 * Whether a database file on disk holds a merchant's own data.
 *
 * A file that exists but has no merchant accounts is a build artifact or a freshly seeded
 * container, not the merchant's shop: restoring the durable snapshot over it loses nothing
 * and is the whole point of keeping one. Only a database with real merchants is left alone.
 * Anything that cannot be read is treated as real data so a snapshot never overwrites it.
 */
export function localDatabaseHasMerchantData(file: string): boolean {
  let database: Database.Database | undefined;
  try {
    database = new Database(file, { fileMustExist: true });
    const row = database.prepare("SELECT COUNT(*) AS count FROM merchant_accounts").get() as { count?: number } | undefined;
    return (row?.count ?? 0) > 0;
  } catch {
    return true;
  } finally {
    try {
      database?.close();
    } catch {
      // A failed close must not change the answer.
    }
  }
}

/**
 * Copy the live database to a temporary file and upload it.
 *
 * `db().backup` is SQLite's own online backup, so the copy is consistent even while
 * requests are writing, and it folds the WAL into the snapshot.
 */
export async function takeSnapshot(store: SnapshotStore, reason: string): Promise<TakeResult> {
  const file = resolveDbPath();
  const tmp = path.join(path.dirname(file), `.snapshot-${process.pid}-${Date.now()}.db`);
  fs.mkdirSync(path.dirname(file), { recursive: true });

  try {
    await db().backup(tmp);
    const data = fs.readFileSync(tmp);
    if (!isSqliteFile(data)) throw new Error("Backup did not produce a SQLite file");
    const digest = sha256(data);
    const previous = await store.latest();
    if (previous && previous.sha256 === digest) {
      return { status: "unchanged", meta: previous };
    }
    const meta = {
      takenAt: new Date().toISOString(),
      bytes: data.length,
      sha256: digest,
      reason,
    };
    const id = await store.put(data, meta);
    await store.prune(KEEP_SNAPSHOTS).catch(() => 0);
    return { status: "stored", meta: { id, ...meta } };
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

/**
 * Replace the local database with a snapshot.
 *
 * The handle is closed before the file is swapped, and the write is a rename so a failure
 * leaves the previous database untouched. Validation happens before anything is closed.
 */
export async function restoreSnapshot(
  store: SnapshotStore,
  options: { id?: string; onlyIfEmpty?: boolean } = {},
): Promise<RestoreResult> {
  const file = resolveDbPath();

  if (options.onlyIfEmpty && fs.existsSync(file) && fs.statSync(file).size > 0) {
    if (localDatabaseHasMerchantData(file)) {
      return { status: "skipped", reason: "A local database already exists" };
    }
  }

  let meta: SnapshotMeta | null = null;
  let data: Buffer | null = null;

  if (options.id) {
    const items = await store.list(KEEP_SNAPSHOTS);
    meta = items.find((item) => item.id === options.id) ?? null;
    if (!meta) return { status: "empty" };
  } else {
    meta = await store.latest();
  }
  if (!meta) return { status: "empty" };

  data = await store.get(meta.id);
  if (!data) throw new Error("The snapshot could not be downloaded");
  if (!isSqliteFile(data)) throw new Error("The stored snapshot is not a SQLite database");

  closeDb();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const incoming = path.join(path.dirname(file), `.restore-${process.pid}-${Date.now()}.db`);
  fs.writeFileSync(incoming, data, { mode: 0o600 });
  fs.renameSync(incoming, file);
  // Stale WAL/SHM files would be applied on top of the restored database.
  for (const suffix of ["-wal", "-shm"]) fs.rmSync(`${file}${suffix}`, { force: true });

  return { status: "restored", meta };
}
