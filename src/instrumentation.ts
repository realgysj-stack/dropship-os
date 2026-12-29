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
  if (summary.state !== "skipped") {
    console.log(`[mongo-sync] boot: ${summary.state} — ${summary.detail}`);
  }
}
