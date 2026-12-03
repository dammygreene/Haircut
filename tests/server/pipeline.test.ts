import { describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { openPglite, type DbHandle } from "@/server/db/client";
import { applyMigrations } from "@/server/db/migrate";
import { assessments, assessmentScenarios, collateralListings, refreshRuns, assets } from "@/server/db/schema";
import { countRows, findAssessmentByPublicId, RunInProgressError } from "@/server/db/repo";
import { refreshAsset, type PipelineSources } from "@/server/pipeline/refresh";
import { recordedSources, recordedFetch } from "@/server/pipeline/sources";
import { syntheticCompleteFetch } from "./transport";
import { CoinGeckoClient } from "@/server/providers/coingecko";
import { fetchKaminoReserves } from "@/server/collateral/kamino";
import { COLLATERAL_MARKETS } from "@/server/collateral/registry";
import { getQuoteOnly } from "@/server/providers/jupiter";
import { assessmentDigest } from "@/domain/report";
import { SOLANA_MINTS } from "@/domain/methodology";

const SOL = SOLANA_MINTS.SOL;
const noSleep = async () => {};

/** drizzle wraps driver errors; the database message is on the cause. */
async function expectDbRejection(p: PromiseLike<unknown>, pattern: RegExp): Promise<void> {
  try {
    await p;
  } catch (err) {
    const cause = (err as { cause?: { message?: string } }).cause?.message ?? (err as Error).message;
    expect(cause).toMatch(pattern);
    return;
  }
  throw new Error("Expected the database to reject the statement.");
}

async function freshDb(): Promise<DbHandle> {
  const h = await openPglite("memory://");
  await applyMigrations(h);
  return h;
}

/** Counts calls so tests can prove a reused run made no provider requests. */
function counting(base: typeof fetch) {
  let calls = 0;
  const impl = (async (input: string | URL | Request, init?: RequestInit) => {
    calls += 1;
    return base(input, init);
  }) as unknown as typeof fetch;
  return { impl, count: () => calls };
}

function sourcesFrom(fetchImpl: typeof fetch): PipelineSources {
  const cg = new CoinGeckoClient({ baseUrl: "https://recorded.invalid/api/v3", apiKey: "t", fetchImpl, sleep: noSleep, useCache: false });
  const jup = { baseUrl: "https://recorded.invalid/swap/v2", apiKey: "", fetchImpl, sleep: noSleep };
  return {
    mode: "recorded",
    coingecko: cg,
    quote: (a) => getQuoteOnly(jup, a),
    collateral: () => Promise.all(COLLATERAL_MARKETS.map((m) => fetchKaminoReserves({ protocol: m.protocol, marketId: m.marketId, fetchImpl, sleep: noSleep }))),
  };
}

describe("refresh pipeline, recorded fixtures", () => {
  it("assesses SOL, persists an immutable assessment and labels it incomplete (not HIGH)", async () => {
    const h = await freshDb();
    const out = await refreshAsset(h.db, recordedSources(), { mint: SOL, runKey: "rec-1" });
    expect(out.kind).toBe("assessed");
    if (out.kind !== "assessed") return;
    expect(out.reused).toBe(false);
    // The recorded set has one included pool and one quote amount that differs from the request.
    expect(out.status).toBe("incomplete");

    const row = await findAssessmentByPublicId(h.db, out.publicId);
    expect(row?.dataMode).toBe("recorded");
    expect(row?.collateralStatus).toBe("VERIFIED_ACCEPTED");
    expect(Number(row?.referencePriceUsd)).toBe(65.0349791671);
    // Market value is the standard notional, never more than USD 100,000.
    expect(Number(row?.marketValueUsd)).toBeLessThanOrEqual(100000);
    expect(Number(row?.marketValueUsd)).toBeGreaterThan(99999);
    // The quote does not describe the requested amount, so no quote recovery is shown.
    expect(row?.quoteOutputUsd).toBeNull();

    const scen = await h.db.select().from(assessmentScenarios).where(sql`assessment_id = ${row!.id}`);
    expect(scen).toHaveLength(3);
    expect(scen.every((s) => s.label === "SIMULATED")).toBe(true);

    const cl = await h.db.select().from(collateralListings);
    expect(cl).toHaveLength(1);
    expect(cl[0]?.status).toBe("VERIFIED_ACCEPTED");
    expect(cl[0]?.evidenceReference).toContain("d4A2prbA2whesmvHaL88BH6Ewn5N4bTSU2Ze8P6Bc4Q");
    await h.close();
  });

  it("returns the existing assessment for a repeated run key without calling any provider", async () => {
    const h = await freshDb();
    const first = await refreshAsset(h.db, recordedSources(), { mint: SOL, runKey: "same-key" });
    const counter = counting(recordedFetch());
    const second = await refreshAsset(h.db, sourcesFrom(counter.impl), { mint: SOL, runKey: "same-key" });
    expect(first.kind).toBe("assessed");
    expect(second.kind).toBe("assessed");
    if (first.kind !== "assessed" || second.kind !== "assessed") return;
    expect(second.reused).toBe(true);
    expect(second.assessmentId).toBe(first.assessmentId);
    expect(counter.count()).toBe(0);
    const c = await countRows(h.db);
    expect(c.assessments).toBe(1);
    expect(c.refresh_runs).toBe(1);
    await h.close();
  });

  it("a new run key creates a new version and leaves the previous version unchanged", async () => {
    const h = await freshDb();
    const a = await refreshAsset(h.db, recordedSources(), { mint: SOL, runKey: "v1" });
    const b = await refreshAsset(h.db, recordedSources(), { mint: SOL, runKey: "v2" });
    if (a.kind !== "assessed" || b.kind !== "assessed") throw new Error("expected assessments");
    expect(b.assessmentId).not.toBe(a.assessmentId);
    expect(b.publicId).not.toBe(a.publicId);
    const c = await countRows(h.db);
    expect(c.assessments).toBe(2);
    await h.close();
  });

  it("database rejects edits to a completed assessment and deletes of it", async () => {
    const h = await freshDb();
    const a = await refreshAsset(h.db, recordedSources(), { mint: SOL, runKey: "imm" });
    if (a.kind !== "assessed") throw new Error("expected assessment");
    await expectDbRejection(h.db.update(assessments).set({ marketValueUsd: "1" }).where(sql`id = ${a.assessmentId}`), /immutable/);
    await expectDbRejection(h.db.delete(assessments).where(sql`id = ${a.assessmentId}`), /immutable/);
    await expectDbRejection(h.db.update(assessmentScenarios).set({ label: "LIVE DATA" }), /immutable/);
    await h.close();
  });

  it("a failed run leaves no assessment, records the reason, and the same key can be retried", async () => {
    const h = await freshDb();
    const failing = counting(async () => new Response("{}", { status: 503 }) as unknown as Response);
    const bad = await refreshAsset(h.db, sourcesFrom(failing.impl), { mint: SOL, runKey: "retry" });
    expect(bad.kind).toBe("failed");
    if (bad.kind !== "failed") return;
    expect(bad.errorCode).toBe("UPSTREAM");
    expect((await countRows(h.db)).assessments).toBe(0);
    // The run is recorded even though no asset row exists yet.
    const [run] = await h.db.select().from(refreshRuns);
    expect(run?.status).toBe("failed");
    expect(run?.errorCode).toBe("UPSTREAM");
    expect(run?.assetId).toBeNull();

    const ok = await refreshAsset(h.db, recordedSources(), { mint: SOL, runKey: "retry" });
    expect(ok.kind).toBe("assessed");
    const runs = await h.db.select().from(refreshRuns);
    expect(runs).toHaveLength(1);
    expect(runs[0]?.id).toBe(run?.id);
    expect(runs[0]?.status).toBe("incomplete");
    expect(runs[0]?.assetId).not.toBeNull();
    await h.close();
  });

  it("refuses to start a run while another worker holds a recent running record", async () => {
    const h = await freshDb();
    // Create the asset via a normal run, then make its run look in-flight.
    await refreshAsset(h.db, recordedSources(), { mint: SOL, runKey: "seed" });
    const [asset] = await h.db.select().from(assets);
    await h.db.insert(refreshRuns).values({ runKey: "busy", mintAddress: SOL, assetId: asset!.id, dataMode: "recorded", status: "running", providerStatus: [], startedAt: new Date() });
    await expect(refreshAsset(h.db, recordedSources(), { mint: SOL, runKey: "busy" })).rejects.toBeInstanceOf(RunInProgressError);
    await h.close();
  });

  it("refuses an asset outside the curated registry", async () => {
    const h = await freshDb();
    await expect(refreshAsset(h.db, recordedSources(), { mint: "NotCurated1111111111111111111111111111111", runKey: "x" })).rejects.toThrow(/curated/);
    await h.close();
  });
});

describe("refresh pipeline, complete path (synthetic test inputs)", () => {
  it("produces a complete assessment whose stored snapshots reproduce the report hash", async () => {
    const h = await freshDb();
    const out = await refreshAsset(h.db, sourcesFrom(syntheticCompleteFetch()), { mint: SOL, runKey: "complete-1" });
    if (out.kind !== "assessed") throw new Error(`expected assessment, got ${JSON.stringify(out)}`);
    expect(out.status).toBe("complete");

    const row = await findAssessmentByPublicId(h.db, out.publicId);
    expect(row?.status).toBe("complete");
    expect(row?.completeness).toBe("HIGH");
    expect(row?.quoteOutputUsd).not.toBeNull();

    // Recompute the digest from the stored, immutable columns only (what verification does).
    const recomputed = assessmentDigest({
      publicId: row!.publicId,
      assessedAt: row!.assessedAt.toISOString(),
      classification: { status: row!.status, dataMode: row!.dataMode, completeness: row!.completeness, collateralStatus: row!.collateralStatus },
      inputs: row!.inputSnapshot,
      results: row!.resultSnapshot,
    });
    expect(recomputed).toBe(row!.reportHash);
    expect(row!.reportHash).toMatch(/^[0-9a-f]{64}$/);
    await h.close();
  });
});
