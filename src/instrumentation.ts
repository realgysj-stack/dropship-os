/**
 * Runs once when the server process starts, before the first request is handled.
 *
 * The MongoDB restore has to happen here: the database is still closed, so the snapshot can
 * replace the file safely instead of racing live queries.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { bootMongoSync } = await import("./lib/mongo/sync");
  const summary = await bootMongoSync();
  // Log every outcome, including "skipped": a missing MONGODB_URI disables backups entirely,
  // and that is exactly the case an operator needs to see in the deploy logs.
  if (summary.state === "failed") console.error(`[mongo-sync] boot: ${summary.state} — ${summary.detail}`);
  else console.log(`[mongo-sync] boot: ${summary.state} — ${summary.detail}`);
}
