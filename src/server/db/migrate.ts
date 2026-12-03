import "server-only";
import type { DbHandle } from "@/server/db/client";
import { MIGRATIONS_FOLDER } from "@/server/db/client";

/** Applies pending SQL migrations in order. Idempotent: already-applied migrations are skipped. */
export async function applyMigrations(handle: DbHandle): Promise<void> {
  if (handle.kind === "pglite") {
    const { migrate } = await import("drizzle-orm/pglite/migrator");
    await migrate(handle.db as never, { migrationsFolder: MIGRATIONS_FOLDER });
  } else {
    const { migrate } = await import("drizzle-orm/node-postgres/migrator");
    await migrate(handle.db as never, { migrationsFolder: MIGRATIONS_FOLDER });
  }
}
