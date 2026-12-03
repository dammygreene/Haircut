import { describe, expect, it } from "vitest";
import { openPglite } from "@/server/db/client";
import { applyMigrations } from "@/server/db/migrate";
import { beginRefreshRun, finishRefreshRun, RunInProgressError, RUN_STALE_AFTER_MS } from "@/server/db/repo";
import { refreshRuns } from "@/server/db/schema";
import { SOLANA_MINTS } from "@/domain/methodology";

const MINT = SOLANA_MINTS.SOL;
const T0 = new Date("2026-12-03T10:00:00Z");

async function freshDb() {
  const h = await openPglite("memory://");
  await applyMigrations(h);
  return h.db;
}

describe("refresh run lifecycle (database)", () => {
  it("creates a run once and refuses a concurrent start for the same key", async () => {
    const db = await freshDb();
    const first = await beginRefreshRun(db, { mint: MINT, runKey: "k1", dataMode: "live", now: T0 });
    expect(first.kind).toBe("created");
    await expect(beginRefreshRun(db, { mint: MINT, runKey: "k1", dataMode: "live", now: new Date(T0.getTime() + 1000) }))
      .rejects.toBeInstanceOf(RunInProgressError);
    expect(await db.select().from(refreshRuns)).toHaveLength(1);
  });

  it("takes over a running row that has gone stale (crashed worker)", async () => {
    const db = await freshDb();
    const first = await beginRefreshRun(db, { mint: MINT, runKey: "k2", dataMode: "live", now: T0 });
    const later = new Date(T0.getTime() + RUN_STALE_AFTER_MS + 1);
    const taken = await beginRefreshRun(db, { mint: MINT, runKey: "k2", dataMode: "live", now: later });
    expect(taken.kind).toBe("resumed");
    expect(taken.runId).toBe(first.kind === "created" ? first.runId : "");
    expect(await db.select().from(refreshRuns)).toHaveLength(1);
  });

  it("resets a failed run under the same key so retry is possible without a duplicate row", async () => {
    const db = await freshDb();
    const first = await beginRefreshRun(db, { mint: MINT, runKey: "k3", dataMode: "live", now: T0 });
    if (first.kind !== "created") throw new Error("expected created");
    await finishRefreshRun(db, first.runId, { status: "failed", providerStatus: [], errorCode: "UPSTREAM", now: T0 });
    const retry = await beginRefreshRun(db, { mint: MINT, runKey: "k3", dataMode: "live", now: new Date(T0.getTime() + 5000) });
    expect(retry.kind).toBe("resumed");
    const rows = await db.select().from(refreshRuns);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.status).toBe("running");
    expect(rows[0]?.errorCode).toBeNull();
  });

  it("keeps different run keys for the same mint as separate runs", async () => {
    const db = await freshDb();
    await beginRefreshRun(db, { mint: MINT, runKey: "a", dataMode: "live", now: T0 });
    await beginRefreshRun(db, { mint: MINT, runKey: "b", dataMode: "live", now: T0 });
    expect(await db.select().from(refreshRuns)).toHaveLength(2);
  });
});
