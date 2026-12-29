/**
 * MongoDB connection settings.
 *
 * They deliberately come from the environment only. A connection string saved in the
 * SQLite database could not bootstrap itself: the container that needs to restore the
 * database is the same one that would have to read the string from it. Set MONGODB_URI in
 * the Render dashboard (or .env locally) and the app can rebuild itself from scratch.
 */

export type MongoConfig = {
  uri: string;
  database: string;
};

export type MongoConfigStatus =
  | { configured: true; database: string }
  | { configured: false; problem: string };

export const DEFAULT_MONGO_DATABASE = "dropship_os";

/** Read and validate the connection settings, or explain what is missing. */
export function describeMongoConfig(env: NodeJS.ProcessEnv = process.env): MongoConfigStatus {
  const uri = env.MONGODB_URI?.trim();
  if (!uri) {
    return {
      configured: false,
      problem: "MONGODB_URI is not set. Add it in the Render dashboard (Environment) and redeploy.",
    };
  }
  if (!/^mongodb(\+srv)?:\/\//i.test(uri)) {
    return { configured: false, problem: "MONGODB_URI must start with mongodb:// or mongodb+srv://." };
  }
  const database = env.MONGODB_DB?.trim() || DEFAULT_MONGO_DATABASE;
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(database)) {
    return { configured: false, problem: "MONGODB_DB must be 1-64 characters of letters, numbers, dash or underscore." };
  }
  return { configured: true, database };
}

export function mongoConfig(env: NodeJS.ProcessEnv = process.env): MongoConfig | null {
  const status = describeMongoConfig(env);
  if (!status.configured) return null;
  return { uri: env.MONGODB_URI!.trim(), database: status.database };
}
