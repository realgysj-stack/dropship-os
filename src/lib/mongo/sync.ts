import fs from "node:fs";
import { resolveDbPath } from "../db";
import { describeMongoConfig, mongoConfig } from "./config";
import { pingMongo, mongoSnapshotStore } from "./store";
import { restoreSnapshot, takeSnapshot, type SnapshotMeta } from "./snapshot";

/**
 * Boot restore and periodic snapshots.
 *
 * A Render deploy starts an empty container. `bootMongoSync` runs from instrumentation
 * before the first request, restores the newest snapshot into the empty database path, then
 * starts a background loop that uploads a fresh snapshot every couple of minutes and once
 * more on SIGTERM (which is what a deploy sends).
 */

const INTERVAL_MS = 120_000;
const BOOT_TIMEOUT_MS = 15_000;
const SNAPSHOT_TIMEOUT_MS = 20_000;

type GlobalWithMongoSync = typeof globalThis & {
  __dropshipMongoTimer?: ReturnType<typeof setInterval>;
  __dropshipMongoHooks?: boolean;
};

export type BootSummary = {
  state: "restored" | "already-present" | "no-snapshot" | "skipped" | "failed";
  detail: string;
};

async function withTimeout<T>(work: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} took longer than ${ms / 1000}s`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function log(message: string, detail?: unknown): void {
  if (detail === undefined) console.log(`[mongo-sync] ${message}`);
  else if (detail instanceof Error) console.error(`[mongo-sync] ${message}`, detail.stack ?? detail.message, detail.cause ?? "");
  else console.error(`[mongo-sync] ${message}`, detail);
}

/** Restore on an empty container, then keep snapshots flowing. Safe to call more than once. */
export async function bootMongoSync(): Promise<BootSummary> {
  if (process.env.NEXT_PHASE === "phase-production-build") {
    return { state: "skipped", detail: "Production build; no database sync" };
  }

  const status = describeMongoConfig();
  if (!status.configured) {
    return { state: "skipped", detail: status.problem };
  }

  const config = mongoConfig();
  if (!config) return { state: "skipped", detail: "MongoDB settings could not be read" };
  const store = mongoSnapshotStore(config);

  let summary: BootSummary;
  try {
    const result = await withTimeout(restoreSnapshot(store, { onlyIfEmpty: true }), BOOT_TIMEOUT_MS, "Restore");
    if (result.status === "restored") {
      log(`Restored database from snapshot taken ${result.meta.takenAt}`);
      summary = { state: "restored", detail: `Restored the snapshot from ${result.meta.takenAt}` };
    } else if (result.status === "empty") {
      summary = { state: "no-snapshot", detail: "No snapshot yet; this container starts with seed data" };
    } else {
      summary = { state: "already-present", detail: result.reason };
    }
  } catch (error) {
    log("Restore failed; continuing with the local database", error);
    // No snapshot loop after a failed restore: the database on disk is the seed, not the
    // customer's data, so uploading it would overwrite the newest good snapshot and the next
    // boot would restore an empty shop. Backups stay off until a restart restores cleanly.
    return { state: "failed", detail: error instanceof Error ? error.message : "Unknown error" };
  }

  startSnapshotLoop();
  return summary;
}

/** Upload a snapshot on a timer and on shutdown. Idempotent. */
export function startSnapshotLoop(): void {
  const g = globalThis as GlobalWithMongoSync;
  if (g.__dropshipMongoTimer) return;

  const run = async (reason: string) => {
    const config = mongoConfig();
    if (!config) return;
    try {
      const result = await withTimeout(takeSnapshot(mongoSnapshotStore(config), reason), SNAPSHOT_TIMEOUT_MS, "Snapshot");
      if (result.status === "stored") log(`Uploaded ${result.meta.bytes} bytes (${reason})`);
    } catch (error) {
      log(`Snapshot failed (${reason})`, error);
    }
  };

  g.__dropshipMongoTimer = setInterval(() => void run("scheduled"), INTERVAL_MS);
  // Do not hold the process open just for the timer.
  g.__dropshipMongoTimer.unref?.();

  if (!g.__dropshipMongoHooks) {
    g.__dropshipMongoHooks = true;
    const shutdown = () => {
      // Render sends SIGTERM on deploy; one last snapshot keeps the newest data.
      void run("shutdown");
    };
    process.once("SIGTERM", shutdown);
    process.once("SIGINT", shutdown);
  }
}

export type MongoStatus = {
  configured: boolean;
  problem: string | null;
  database: string | null;
  localBytes: number;
  ping: { ok: boolean; message: string; latencyMs: number } | null;
  snapshots: SnapshotMeta[];
  error: string | null;
};

/** Everything the admin database page needs, with every cluster call time-boxed. */
export async function mongoStatus(): Promise<MongoStatus> {
  const status = describeMongoConfig();
  let localBytes = 0;
  try {
    localBytes = fs.statSync(resolveDbPath()).size;
  } catch {
    localBytes = 0;
  }

  if (!status.configured) {
    return {
      configured: false,
      problem: status.problem,
      database: null,
      localBytes,
      ping: null,
      snapshots: [],
      error: null,
    };
  }

  const config = mongoConfig();
  if (!config) {
    return {
      configured: false,
      problem: "MongoDB settings could not be read",
      database: null,
      localBytes,
      ping: null,
      snapshots: [],
      error: null,
    };
  }

  const store = mongoSnapshotStore(config);
  try {
    const [ping, snapshots] = await Promise.all([
      withTimeout(pingMongo(config), 5000, "Ping"),
      withTimeout(store.list(8), 5000, "Listing snapshots"),
    ]);
    return {
      configured: true,
      problem: null,
      database: config.database,
      localBytes,
      ping,
      snapshots,
      error: null,
    };
  } catch (error) {
    return {
      configured: true,
      problem: null,
      database: config.database,
      localBytes,
      ping: null,
      snapshots: [],
      error: error instanceof Error ? error.message : "Could not reach MongoDB",
    };
  }
}

export type BackupResult = { ok: boolean; message: string; snapshot: SnapshotMeta | null };

/** Upload a snapshot now, for the admin button. */
export async function backupNow(reason = "manual"): Promise<BackupResult> {
  const config = mongoConfig();
  if (!config) return { ok: false, message: describeMongoConfig().configured ? "MongoDB settings are invalid" : "MONGODB_URI is not set", snapshot: null };
  try {
    const result = await withTimeout(takeSnapshot(mongoSnapshotStore(config), reason), SNAPSHOT_TIMEOUT_MS, "Snapshot");
    if (result.status === "stored" || result.status === "unchanged") {
      const size = Math.round(result.meta.bytes / 1024);
      return result.status === "stored"
        ? { ok: true, message: `Backed up ${size} KB to MongoDB.`, snapshot: result.meta }
        : { ok: true, message: "MongoDB already holds this exact database; nothing changed.", snapshot: result.meta };
    }
    return { ok: false, message: "The local database was empty; nothing to back up.", snapshot: null };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "Backup failed", snapshot: null };
  }
}

/** Restore the newest snapshot into the running app, for the admin button. */
export async function restoreLatest(): Promise<BackupResult> {
  const config = mongoConfig();
  if (!config) return { ok: false, message: "MONGODB_URI is not set", snapshot: null };
  try {
    const result = await withTimeout(restoreSnapshot(mongoSnapshotStore(config)), SNAPSHOT_TIMEOUT_MS, "Restore");
    if (result.status === "restored") {
      return { ok: true, message: `Restored the snapshot from ${result.meta.takenAt}. Reload the admin to see the older data.`, snapshot: result.meta };
    }
    return { ok: false, message: "MongoDB has no snapshot to restore yet.", snapshot: null };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "Restore failed", snapshot: null };
  }
}
