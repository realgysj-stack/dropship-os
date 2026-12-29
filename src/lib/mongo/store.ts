import { Readable } from "node:stream";
import { GridFSBucket, MongoClient, ObjectId } from "mongodb";
import type { MongoConfig } from "./config";
import type { SnapshotMeta, SnapshotStore } from "./snapshot";

/**
 * MongoDB client and the GridFS-backed snapshot store.
 *
 * Snapshots are binary, so GridFS is the right container: it streams files larger than the
 * 16 MB document limit and keeps metadata beside each one. Only the newest 20 are kept.
 */

const BUCKET = "db_snapshots";
const CONNECT_TIMEOUT_MS = 6000;

type GlobalWithMongo = typeof globalThis & { __dropshipMongo?: MongoClient };

/** One pooled client per process, reused across hot reloads. */
export function mongoClient(config: MongoConfig): MongoClient {
  const g = globalThis as GlobalWithMongo;
  if (!g.__dropshipMongo) {
    g.__dropshipMongo = new MongoClient(config.uri, {
      appName: "elberto-shops",
      serverSelectionTimeoutMS: CONNECT_TIMEOUT_MS,
      connectTimeoutMS: CONNECT_TIMEOUT_MS,
      maxPoolSize: 5,
      retryWrites: true,
    });
  }
  return g.__dropshipMongo;
}

export async function closeMongoClient(): Promise<void> {
  const g = globalThis as GlobalWithMongo;
  const client = g.__dropshipMongo;
  delete g.__dropshipMongo;
  if (client) await client.close().catch(() => undefined);
}

function bucket(config: MongoConfig): GridFSBucket {
  return new GridFSBucket(mongoClient(config).db(config.database), { bucketName: BUCKET });
}

type FileMetadata = { takenAt?: unknown; bytes?: unknown; sha256?: unknown; reason?: unknown };

function toMeta(id: ObjectId | string, file: { metadata?: unknown; uploadDate?: Date }): SnapshotMeta {
  const metadata = (file.metadata ?? {}) as FileMetadata;
  return {
    id: String(id),
    takenAt: typeof metadata.takenAt === "string" ? metadata.takenAt : (file.uploadDate?.toISOString() ?? new Date().toISOString()),
    bytes: typeof metadata.bytes === "number" ? metadata.bytes : 0,
    sha256: typeof metadata.sha256 === "string" ? metadata.sha256 : "",
    reason: typeof metadata.reason === "string" ? metadata.reason : "scheduled",
  };
}

export function mongoSnapshotStore(config: MongoConfig): SnapshotStore {
  return {
    async put(data, meta) {
      const files = bucket(config);
      const upload = files.openUploadStream(`snapshot-${meta.takenAt.replace(/[:.]/g, "-")}.db`, {
        metadata: { ...meta },
        contentType: "application/vnd.sqlite3",
      });
      await new Promise<void>((resolve, reject) => {
        upload.once("finish", () => resolve());
        upload.once("error", reject);
        Readable.from(data).pipe(upload);
      });
      return String(upload.id);
    },

    async latest() {
      const [file] = await bucket(config)
        .find({}, { sort: { uploadDate: -1 }, limit: 1 })
        .toArray();
      return file ? toMeta(file._id, file) : null;
    },

    async list(limit) {
      const files = await bucket(config)
        .find({}, { sort: { uploadDate: -1 }, limit: Math.max(1, limit) })
        .toArray();
      return files.map((file) => toMeta(file._id, file));
    },

    async get(id) {
      if (!ObjectId.isValid(id)) return null;
      const files = bucket(config);
      return new Promise<Buffer | null>((resolve, reject) => {
        const chunks: Buffer[] = [];
        const download = files.openDownloadStream(new ObjectId(id));
        download.on("data", (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
        download.once("end", () => resolve(Buffer.concat(chunks)));
        download.once("error", (error: Error & { code?: string }) => {
          if (error.code === "ENOENT" || /not found/i.test(error.message)) resolve(null);
          else reject(error);
        });
      });
    },

    async prune(keep) {
      const files = await bucket(config)
        .find({}, { sort: { uploadDate: -1 } })
        .toArray();
      const stale = files.slice(Math.max(1, keep));
      for (const file of stale) {
        await bucket(config).delete(file._id).catch(() => undefined);
      }
      return stale.length;
    },
  };
}

/** Read-only round trip used by the admin "Test connection" button. */
export async function pingMongo(config: MongoConfig): Promise<{ ok: boolean; message: string; latencyMs: number }> {
  const started = Date.now();
  try {
    await mongoClient(config).db(config.database).command({ ping: 1 });
    return { ok: true, message: "MongoDB answered a ping and the credentials are accepted.", latencyMs: Date.now() - started };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    const friendly = /authentication|credential/i.test(message)
      ? "MongoDB rejected the credentials. Check the username and password in MONGODB_URI, and that the password is URL-encoded."
      : /ENOTFOUND|ETIMEDOUT|timed out|Server selection/i.test(message)
        ? "Could not reach the cluster. Check the host in MONGODB_URI and that this server's IP is allowed in MongoDB Atlas."
        : "MongoDB refused the connection. Check MONGODB_URI.";
    return { ok: false, message: friendly, latencyMs: Date.now() - started };
  }
}
