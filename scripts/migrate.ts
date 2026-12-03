import "server-only";
import { describeError } from "@/server/diagnostics/describe-error";
import { openDatabase } from "@/server/db/client";
import { applyMigrations } from "@/server/db/migrate";
import { countRows } from "@/server/db/repo";
import { getEnv } from "@/server/env";

/** Applies pending migrations to DATABASE_URL, or to the embedded PGlite database when it is empty. */
async function main() {
  const env = getEnv();
  const handle = await openDatabase(env.DATABASE_URL);
  try {
    await applyMigrations(handle);
    const counts = await countRows(handle.db);
    console.log(`Migrations applied (${handle.kind}). Row counts:`, counts);
  } finally {
    await handle.close();
  }
}

main().catch((err: unknown) => {
  console.error("Migration failed:", describeError(err));
  process.exit(1);
});
