import { describe, expect, it } from "vitest";
import { openPglite, type Db } from "@/server/db/client";
import { applyMigrations } from "@/server/db/migrate";
import { refreshAsset } from "@/server/pipeline/refresh";
import { recordedSources } from "@/server/pipeline/sources";
import { SOLANA_MINTS } from "@/domain/methodology";
import { loadAllSummaries, loadDetail, loadLatestForMint, loadLatestSummaries, overviewOf } from "@/server/read/assessments";
import { simulateStored } from "@/server/simulate/run";
import { syntheticCompleteFetch, testSources } from "./transport";

const SOL = SOLANA_MINTS.SOL;

async function freshDb(): Promise<Db> {
  const h = await openPglite("memory://");
  await applyMigrations(h);
  return h.db;
}

async function seedRecorded(db: Db) {
  const out = await refreshAsset(db, recordedSources(), { mint: SOL, runKey: `read-rec-${Math.random()}` });
  if (out.kind !== "assessed") throw new Error("recorded seed failed");
  return out;
}

async function seedComplete(db: Db) {
  const out = await refreshAsset(db, testSources(syntheticCompleteFetch()), { mint: SOL, runKey: `read-cmp-${Math.random()}` });
  if (out.kind !== "assessed" || out.status !== "complete") throw new Error("expected complete");
  return out;
}

describe("read model: empty store", () => {
  it("reports nothing rather than zeros that look like data", async () => {
    const db = await freshDb();
    expect(await loadAllSummaries(db)).toEqual([]);
    expect(await loadLatestSummaries(db)).toEqual([]);
    expect(await loadLatestForMint(db, SOL)).toBeNull();
    expect(await loadDetail(db, "ABCDEFGHJK")).toBeNull();
    const o = overviewOf([]);
    expect(o.assessedAssets).toBe(0);
    expect(o.latestAssessedAt).toBeNull();
    expect(o.medianSevereHaircutPct).toBeNull();
  });
});

describe("read model: stored assessments", () => {
  it("labels a recorded assessment RECORDED and never LIVE, and shows the stored collateral state", async () => {
    const db = await freshDb();
    const rec = await seedRecorded(db);
    const latest = await loadLatestForMint(db, SOL);
    expect(latest?.publicId).toBe(rec.publicId);
    expect(latest?.dataMode).toBe("recorded");
    expect(latest?.status).toBe("incomplete");
    expect(latest?.completeness).toBe("MEDIUM");
    expect(latest?.collateralStatus).toBe("VERIFIED_ACCEPTED");
    expect(latest?.attestationState).toBe("NOT_PUBLISHED");
    expect(latest?.quote.status).toBe("unavailable");
    expect(latest?.quote.reasonCode).toBe("NOT_FOUND");
    expect(latest?.scenarios.map((s) => s.key)).toEqual(["standard", "moderate", "severe"]);
    expect(latest?.evidenceCount).toBeGreaterThan(0);
  });

  it("returns the newest assessment per asset and keeps history on the detail page", async () => {
    const db = await freshDb();
    const first = await seedRecorded(db);
    const second = await seedComplete(db);
    const latest = await loadLatestSummaries(db);
    expect(latest).toHaveLength(1);
    expect(latest[0]?.publicId).toBe(second.publicId);
    const detail = await loadDetail(db, second.publicId);
    expect(detail?.history.map((h) => h.publicId)).toEqual([second.publicId, first.publicId]);
  });

  it("the detail view exposes pools with exclusion reasons, evidence without bodies, and an unchanged report hash", async () => {
    const db = await freshDb();
    const out = await seedComplete(db);
    const detail = await loadDetail(db, out.publicId);
    expect(detail).not.toBeNull();
    expect(detail!.pools.some((p) => !p.included && p.exclusionReasons.length > 0)).toBe(true);
    expect(detail!.pools.filter((p) => p.included).length).toBeGreaterThanOrEqual(2);
    expect(detail!.evidence.every((e) => /^[0-9a-f]{12}$/.test(e.bodySha256Prefix))).toBe(true);
    expect(JSON.stringify(detail!.evidence)).not.toContain("price_usd");
    expect(detail!.reportHashCheck).toBe("matches");
    expect(detail!.collateralMarkets[0]?.status).toBe("VERIFIED_ACCEPTED");
    expect(detail!.attestation.state).toBe("NOT_PUBLISHED");
  });

  it("the overview counts only the latest assessment per asset and states its data modes", async () => {
    const db = await freshDb();
    await seedRecorded(db);
    await seedComplete(db);
    const o = overviewOf(await loadLatestSummaries(db));
    expect(o.assessedAssets).toBe(1);
    expect(o.completeAssessments).toBe(1);
    expect(o.dataModes).toEqual({ live: 0, recorded: 1 });
    expect(o.verifiedCollateral).toBe(1);
    expect(o.medianSevereHaircutPct).not.toBeNull();
  });
});

describe("stress simulator (reruns the engine on stored inputs)", () => {
  it("reproduces the stored severe scenario exactly from its own inputs", async () => {
    const db = await freshDb();
    const out = await seedComplete(db);
    const sim = await simulateStored(db, { publicId: out.publicId, priceShockPct: "25", liquidityReductionPct: "50" });
    expect(sim.kind).toBe("ok");
    if (sim.kind !== "ok") return;
    expect(sim.storedSevere).not.toBeNull();
    expect(sim.result.recoveryUsd).toBe(sim.storedSevere!.recoveryUsd);
    expect(sim.result.haircutPct).toBe(sim.storedSevere!.haircutPct);
    expect(sim.result.label).toBe("SIMULATED");
    expect(sim.result.key).toBe("custom");
  });

  it("a custom shock changes the result and writes nothing", async () => {
    const db = await freshDb();
    const out = await seedComplete(db);
    const before = await loadAllSummaries(db);
    const gentle = await simulateStored(db, { publicId: out.publicId, priceShockPct: "5", liquidityReductionPct: "0" });
    const harsh = await simulateStored(db, { publicId: out.publicId, priceShockPct: "60", liquidityReductionPct: "80" });
    expect(gentle.kind === "ok" && harsh.kind === "ok").toBe(true);
    if (gentle.kind !== "ok" || harsh.kind !== "ok") return;
    expect(Number(harsh.result.haircutPct)).toBeGreaterThan(Number(gentle.result.haircutPct));
    expect(await loadAllSummaries(db)).toEqual(before);
  });

  it("refuses values the methodology does not allow, with the engine's own issues", async () => {
    const db = await freshDb();
    const out = await seedComplete(db);
    const bad = await simulateStored(db, { publicId: out.publicId, priceShockPct: "150", liquidityReductionPct: "0" });
    expect(bad.kind).toBe("invalid");
    if (bad.kind === "invalid") expect(bad.issues.join(" ")).toMatch(/price shock/i);
  });

  it("reports unknown assessments as not found", async () => {
    const db = await freshDb();
    expect(await simulateStored(db, { publicId: "ZZZZZZZZZ2", priceShockPct: "1", liquidityReductionPct: "1" })).toEqual({ kind: "not_found" });
  });
});
