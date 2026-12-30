import { beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import Database from "better-sqlite3";
import type { SnapshotMeta } from "@/lib/mongo/snapshot";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dropship-mongo-"));
process.env.DATABASE_PATH = path.join(tmpDir, "mongo.db");

const { describeMongoConfig, mongoConfig, DEFAULT_MONGO_DATABASE } = await import("@/lib/mongo/config");
const { isSqliteFile, localDatabaseHasMerchantData, restoreSnapshot, takeSnapshot, KEEP_SNAPSHOTS } = await import("@/lib/mongo/snapshot");
const { db, resolveDbPath } = await import("@/lib/db");

/**
 * A snapshot store that behaves like GridFS without needing a cluster: inserts are ordered,
 * the newest is last, and pruning drops the oldest.
 */
function memoryStore() {
  const items: { meta: SnapshotMeta; data: Buffer }[] = [];
  let counter = 0;
  return {
    items,
    async put(data: Buffer, meta: Omit<SnapshotMeta, "id">) {
      counter += 1;
      const id = `snap-${counter}`;
      items.push({ meta: { id, ...meta }, data });
      return id;
    },
    async latest() {
      return items.length > 0 ? items[items.length - 1]!.meta : null;
    },
    async get(id: string) {
      return items.find((item) => item.meta.id === id)?.data ?? null;
    },
    async list(limit: number) {
      return [...items]
        .reverse()
        .slice(0, limit)
        .map((item) => item.meta);
    },
    async prune(keep: number) {
      const removed = Math.max(0, items.length - keep);
      items.splice(0, removed);
      return removed;
    },
  };
}

function marker(text: string): void {
  db().prepare("INSERT INTO events (type, message, meta) VALUES (?, ?, ?)").run("test", text, "{}");
}

function markers(): string[] {
  return db().prepare("SELECT message FROM events WHERE type = 'test' ORDER BY id").all().map((row) => (row as { message: string }).message);
}

describe("MongoDB configuration", () => {
  it("reports a missing URI instead of guessing", () => {
    const status = describeMongoConfig({} as unknown as NodeJS.ProcessEnv);
    expect(status.configured).toBe(false);
    if (!status.configured) expect(status.problem).toMatch(/MONGODB_URI/);
  });

  it("rejects a non-Mongo URI and a bad database name", () => {
    expect(describeMongoConfig({ MONGODB_URI: "https://example.com" } as unknown as NodeJS.ProcessEnv).configured).toBe(false);
    expect(
      describeMongoConfig({ MONGODB_URI: "mongodb+srv://user:pw@cluster.mongodb.net", MONGODB_DB: "bad name!" } as unknown as NodeJS.ProcessEnv)
        .configured,
    ).toBe(false);
  });

  it("accepts an Atlas SRV string and defaults the database name", () => {
    const status = describeMongoConfig({ MONGODB_URI: "mongodb+srv://user:pw@cluster.mongodb.net" } as unknown as NodeJS.ProcessEnv);
    expect(status).toEqual({ configured: true, database: DEFAULT_MONGO_DATABASE });
    expect(mongoConfig({ MONGODB_URI: "mongodb://localhost:27017" } as unknown as NodeJS.ProcessEnv)).toEqual({
      uri: "mongodb://localhost:27017",
      database: DEFAULT_MONGO_DATABASE,
    });
  });
});

describe("database snapshots", () => {
  beforeAll(() => {
    expect(fs.existsSync(resolveDbPath())).toBe(false);
  });

  it("recognises a SQLite file and rejects anything else", () => {
    expect(isSqliteFile(Buffer.from("SQLite format 3\u0000rest of the header"))).toBe(true);
    expect(isSqliteFile(Buffer.from("<html>not a database</html>"))).toBe(false);
  });

  it("uploads the seeded database and skips an unchanged copy", async () => {
    const store = memoryStore();
    const first = await takeSnapshot(store, "test");
    expect(first.status).toBe("stored");
    expect(store.items).toHaveLength(1);
    expect(store.items[0]!.meta.bytes).toBeGreaterThan(0);
    expect(store.items[0]!.meta.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(store.items[0]!.meta.sha256).toBe(createHash("sha256").update(store.items[0]!.data).digest("hex"));

    const again = await takeSnapshot(store, "test");
    expect(again.status).toBe("unchanged");
    expect(store.items).toHaveLength(1);
  });

  it("restores an older snapshot over live data", async () => {
    const store = memoryStore();
    marker("before-snapshot");
    const snapshot = await takeSnapshot(store, "manual");
    expect(snapshot.status).toBe("stored");
    marker("after-snapshot");
    expect(markers()).toContain("after-snapshot");

    const restored = await restoreSnapshot(store);
    expect(restored.status).toBe("restored");
    expect(markers()).toContain("before-snapshot");
    expect(markers()).not.toContain("after-snapshot");
  });

  it("restores the snapshot over a local database that holds no merchant data", async () => {
    const store = memoryStore();
    marker("before-snapshot");
    expect((await takeSnapshot(store, "manual")).status).toBe("stored");
    marker("after-snapshot");
    const result = await restoreSnapshot(store, { onlyIfEmpty: true });
    expect(result.status).toBe("restored");
    expect(markers()).toContain("before-snapshot");
    expect(markers()).not.toContain("after-snapshot");
  });

  it("treats a database with no merchant accounts as disposable", () => {
    const file = path.join(tmpDir, "seed-only.db");
    fs.rmSync(file, { force: true });
    const database = new Database(file);
    database.exec("CREATE TABLE merchant_accounts (id INTEGER PRIMARY KEY, email TEXT)");
    database.close();
    expect(localDatabaseHasMerchantData(file)).toBe(false);
    fs.rmSync(file, { force: true });
  });

  it("treats a database that holds merchant accounts as real data", () => {
    const file = path.join(tmpDir, "merchant-data.db");
    fs.rmSync(file, { force: true });
    const database = new Database(file);
    database.exec("CREATE TABLE merchant_accounts (id INTEGER PRIMARY KEY, email TEXT)");
    database.prepare("INSERT INTO merchant_accounts (email) VALUES (?)").run("owner@example.com");
    database.close();
    expect(localDatabaseHasMerchantData(file)).toBe(true);
    fs.rmSync(file, { force: true });
  });

  it("says so when MongoDB has no snapshot", async () => {
    const store = memoryStore();
    expect(await restoreSnapshot(store)).toEqual({ status: "empty" });
  });

  it("refuses a snapshot that is not a SQLite file and leaves the database intact", async () => {
    const store = memoryStore();
    await store.put(Buffer.from("<html>corrupt</html>"), {
      takenAt: new Date().toISOString(),
      bytes: 21,
      sha256: "x",
      reason: "corrupt",
    });
    marker("still-here");
    await expect(restoreSnapshot(store)).rejects.toThrow(/not a SQLite database/);
    expect(markers()).toContain("still-here");
  });

  it("keeps only the configured number of snapshots", async () => {
    const store = memoryStore();
    for (let index = 0; index < KEEP_SNAPSHOTS + 3; index += 1) {
      await store.put(Buffer.from(`copy-${index}`), {
        takenAt: new Date(Date.now() + index).toISOString(),
        bytes: 10,
        sha256: `hash-${index}`,
        reason: "test",
      });
    }
    const removed = await store.prune(KEEP_SNAPSHOTS);
    expect(removed).toBe(3);
    expect(store.items).toHaveLength(KEEP_SNAPSHOTS);
    expect(store.items[0]!.meta.reason).toBe("test");
    expect(store.items.at(-1)!.data.toString()).toBe(`copy-${KEEP_SNAPSHOTS + 2}`);
  });
});
