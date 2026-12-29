// Deletes the local SQLite database so the next request reseeds a fresh demo store.
import fs from "node:fs";
import path from "node:path";

const target = process.env.DATABASE_PATH || path.join(process.cwd(), "data", "dropship.db");
for (const suffix of ["", "-wal", "-shm", "-journal"]) {
  const file = target + suffix;
  if (fs.existsSync(file)) {
    fs.rmSync(file);
    console.log(`removed ${path.relative(process.cwd(), file)}`);
  }
}
console.log("Database reset. Start the app and the demo store will reseed.");
