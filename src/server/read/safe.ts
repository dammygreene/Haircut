import "server-only";
import { getDb } from "@/server/db/client";
import { getEnv } from "@/server/env";
import type { Db } from "@/server/db/client";

/**
 * Runs a read against the store. A failure becomes an explicit result the page renders as an error
 * state. It is never converted into empty or zero values. Internal error text is logged, not shown.
 */
export type ReadResult<T> = { ok: true; data: T } | { ok: false; message: string };

export async function readStore<T>(fn: (db: Db) => Promise<T>): Promise<ReadResult<T>> {
  try {
    const { db } = await getDb();
    return { ok: true, data: await fn(db) };
  } catch (err) {
    console.error("HAIRCUT read failed:", err instanceof Error ? err.message : "unknown error");
    return { ok: false, message: "The assessment store could not be read." };
  }
}

/** The freshness window in minutes. Falls back to the documented default only if env cannot be parsed. */
export function staleMinutes(): number {
  try {
    return getEnv().SNAPSHOT_STALE_AFTER_MINUTES;
  } catch {
    return 180;
  }
}
