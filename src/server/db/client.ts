import { promises as fs } from "node:fs";
import "server-only";
import path from "node:path";
import type { PgDatabase } from "drizzle-orm/pg-core";
import { getEnv } from "@/server/env";
import * as schema from "@/server/db/schema";

/**
 * Database handle shared by the repository layer. Two drivers, one schema:
 *  - DATABASE_URL empty: embedded PGlite in ./.data/haircut-pglite (local development, demo).
 *  - DATABASE_URL set: PostgreSQL via node-postgres (Supabase or any Postgres 14+).
 * Migrations are applied explicitly by scripts/migrate.ts; this module never alters a schema.
 */
export type Db = PgDatabase<never, typeof schema>;

export const MIGRATIONS_FOLDER = path.resolve(process.cwd(), "drizzle");

export interface DbHandle {
  db: Db;
  kind: "pglite" | "postgres";
  close: () => Promise<void>;
}

const globalForDb = globalThis as unknown as { __haircutDb?: Promise<DbHandle> };

export function openDatabase(url: string, pgliteDir?: string): Promise<DbHandle> {
  if (url.trim()) return openPostgres(url);
  return openPglite(pgliteDir ?? path.resolve(process.cwd(), ".data/haircut-pglite"));
}

export async function openPglite(dataDir: string): Promise<DbHandle> {
  if (dataDir !== "memory://") await fs.mkdir(dataDir, { recursive: true });
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const client = new PGlite(dataDir);
  await client.waitReady;
  const db = drizzle(client, { schema }) as unknown as Db;
  return { db, kind: "pglite", close: () => client.close() };
}

export async function openPostgres(url: string): Promise<DbHandle> {
  const { default: pg } = await import("pg");
  const { drizzle } = await import("drizzle-orm/node-postgres");
  const pool = new pg.Pool({ connectionString: url, max: 5, connectionTimeoutMillis: 10_000 });
  const db = drizzle(pool, { schema }) as unknown as Db;
  return { db, kind: "postgres", close: () => pool.end() };
}

/** Process-wide singleton for the running app and scripts. */
export function getDb(): Promise<DbHandle> {
  if (!globalForDb.__haircutDb) {
    const env = getEnv();
    globalForDb.__haircutDb = openDatabase(env.DATABASE_URL);
  }
  return globalForDb.__haircutDb;
}
