import { and, desc, eq, sql } from "drizzle-orm";
import type { Db } from "@/server/db/client";
import type { EvidenceRecord } from "@/server/provenance/collector";
import {
  assessmentScenarios,
  assessments,
  assets,
  attestations,
  collateralListings,
  marketSnapshots,
  providerEvidence,
  poolSnapshots,
  refreshRuns,
} from "@/server/db/schema";

export type RunStatus = "running" | "succeeded" | "incomplete" | "failed";
export const RUN_STALE_AFTER_MS = 10 * 60_000;

export class RunInProgressError extends Error {
  constructor(runKey: string) {
    super(`A refresh with key ${runKey} is already running for this asset. Retry after it finishes.`);
    this.name = "RunInProgressError";
  }
}

export interface AssetUpsert {
  mint: string;
  name: string;
  symbol: string;
  decimals: number;
  imageUrl: string | null;
  coingeckoCoinId: string | null;
  metadataSource: string;
  metadataObservedAt: Date | null;
}

export async function upsertAsset(db: Db, a: AssetUpsert) {
  const now = new Date();
  const [row] = await db
    .insert(assets)
    .values({
      network: "solana",
      mintAddress: a.mint,
      name: a.name,
      symbol: a.symbol,
      decimals: a.decimals,
      imageUrl: a.imageUrl,
      coingeckoCoinId: a.coingeckoCoinId,
      metadataSource: a.metadataSource,
      metadataObservedAt: a.metadataObservedAt,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [assets.network, assets.mintAddress],
      set: {
        name: a.name,
        symbol: a.symbol,
        decimals: a.decimals,
        imageUrl: a.imageUrl,
        coingeckoCoinId: a.coingeckoCoinId,
        metadataSource: a.metadataSource,
        metadataObservedAt: a.metadataObservedAt,
        updatedAt: now,
      },
    })
    .returning();
  if (!row) throw new Error("Asset upsert returned no row.");
  return row;
}

export async function findAssetByMint(db: Db, mint: string) {
  const [row] = await db.select().from(assets).where(and(eq(assets.network, "solana"), eq(assets.mintAddress, mint))).limit(1);
  return row ?? null;
}

export type BeginRunResult =
  | { kind: "created"; runId: string }
  | { kind: "resumed"; runId: string }
  | { kind: "reused"; runId: string; assessmentId: string; status: RunStatus };

/**
 * Idempotent run start, keyed by (mint, runKey). No provider call happens before this returns.
 *  - finished (succeeded / incomplete): return the existing assessment; nothing is recomputed.
 *  - failed: the same key may be retried; the same row is reset to running.
 *  - running and recent: refuse (another worker owns it).
 *  - running and older than RUN_STALE_AFTER_MS: a crashed worker; take it over.
 */
export async function beginRefreshRun(
  db: Db,
  args: { mint: string; runKey: string; dataMode: "live" | "recorded"; now: Date },
): Promise<BeginRunResult> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const [existing] = await db
      .select()
      .from(refreshRuns)
      .where(and(eq(refreshRuns.mintAddress, args.mint), eq(refreshRuns.runKey, args.runKey)))
      .limit(1);

    if (!existing) {
      try {
        const [created] = await db
          .insert(refreshRuns)
          .values({
            runKey: args.runKey,
            mintAddress: args.mint,
            dataMode: args.dataMode,
            status: "running",
            providerStatus: [],
            startedAt: args.now,
          })
          .returning({ id: refreshRuns.id });
        if (!created) throw new Error("Refresh run insert returned no row.");
        return { kind: "created", runId: created.id };
      } catch (err) {
        // Lost a race with a concurrent start for the same key: re-read and decide.
        if (attempt === 0 && isUniqueViolation(err)) continue;
        throw err;
      }
    }

    if (existing.status === "succeeded" || existing.status === "incomplete") {
      const [a] = await db.select({ id: assessments.id }).from(assessments).where(eq(assessments.refreshRunId, existing.id)).limit(1);
      if (!a) throw new Error("A finished refresh run has no assessment. This is a data integrity fault.");
      return { kind: "reused", runId: existing.id, assessmentId: a.id, status: existing.status };
    }

    const age = args.now.getTime() - new Date(existing.startedAt).getTime();
    if (existing.status === "running" && age < RUN_STALE_AFTER_MS) throw new RunInProgressError(args.runKey);

    // failed, or running but stale: reset the same row so the key stays unique.
    const updated = await db
      .update(refreshRuns)
      .set({ status: "running", providerStatus: [], errorCode: null, startedAt: args.now, finishedAt: null, dataMode: args.dataMode })
      .where(and(eq(refreshRuns.id, existing.id), eq(refreshRuns.status, existing.status)))
      .returning({ id: refreshRuns.id });
    if (updated.length === 1) return { kind: "resumed", runId: existing.id };
    // Another worker changed the row between read and write: loop once more.
  }
  throw new RunInProgressError(args.runKey);
}

export async function attachAssetToRun(db: Db, runId: string, assetId: string): Promise<void> {
  await db.update(refreshRuns).set({ assetId }).where(eq(refreshRuns.id, runId));
}

export async function finishRefreshRun(
  db: Db,
  runId: string,
  args: { status: Exclude<RunStatus, "running">; providerStatus: unknown; errorCode: string | null; now: Date },
): Promise<void> {
  await db
    .update(refreshRuns)
    .set({ status: args.status, providerStatus: args.providerStatus as object, errorCode: args.errorCode, finishedAt: args.now })
    .where(eq(refreshRuns.id, runId));
}

export function isUniqueViolation(err: unknown): boolean {
  const code = (err as { code?: string } | null)?.code ?? (err as { cause?: { code?: string } } | null)?.cause?.code;
  return code === "23505";
}

export interface AssessmentInsert {
  /** Provider evidence committed with the assessment. Summaries are in inputSnapshot. */
  evidence: EvidenceRecord[];
  publicId: string;
  assetId: string;
  refreshRunId: string;
  runKey: string;
  status: "complete" | "incomplete";
  completeness: "HIGH" | "MEDIUM" | "LOW";
  collateralStatus: "VERIFIED_ACCEPTED" | "WATCHLIST" | "NOT_VERIFIED" | "DELISTED_OR_DISABLED";
  dataMode: "live" | "recorded";
  assessmentQuantity: string;
  outputMint: string;
  referencePriceUsd: string | null;
  marketValueUsd: string | null;
  quoteOutputAmount: string | null;
  quoteOutputUsd: string | null;
  quoteProvider: string | null;
  quoteObservedAt: Date | null;
  methodologyVersion: string;
  canonicalizationVersion: string;
  assessedAt: Date;
  inputSnapshot: object;
  resultSnapshot: object;
  dataQuality: object;
  reportHash: string;
  scenarios: {
    scenarioKey: string;
    status: "computed" | "withheld" | "unavailable";
    reason: string | null;
    priceShockPct: string;
    liquidityReductionPct: string;
    additionalImpactPct: string | null;
    recoveryUsd: string | null;
    recoveryPct: string | null;
    haircutPct: string | null;
    debtShortfallUsd: string | null;
    label: string;
    assumptions: string[];
  }[];
  pools: {
    poolAddress: string;
    dexId: string | null;
    poolName: string | null;
    baseMint: string | null;
    quoteMint: string | null;
    tokenPriceUsd: string | null;
    reserveInUsd: string | null;
    volume24hUsd: string | null;
    transactions24h: number | null;
    poolCreatedAt: Date | null;
    included: boolean;
    exclusionCodes: string[];
    fetchedAt: Date;
  }[];
  market: {
    provider: string;
    endpoint: string;
    priceUsd: string | null;
    marketCapUsd: string | null;
    fdvUsd: string | null;
    totalReserveUsd: string | null;
    volume24hUsd: string | null;
    fetchedAt: Date;
  };
  collateral: {
    protocolName: string;
    marketId: string;
    status: "VERIFIED_ACCEPTED" | "WATCHLIST" | "NOT_VERIFIED" | "DELISTED_OR_DISABLED";
    reasonCode: string;
    reviewNote: string;
    evidenceType: string;
    evidenceUrl: string | null;
    evidenceReference: string | null;
    verifiedAt: Date | null;
    checkedAt: Date;
  }[];
}

/**
 * Writes one immutable assessment with its scenarios, pool observations, market observation and
 * collateral evidence. Everything commits together or not at all.
 */
export async function insertAssessment(db: Db, a: AssessmentInsert): Promise<string> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(assessments)
      .values({
        publicId: a.publicId,
        assetId: a.assetId,
        refreshRunId: a.refreshRunId,
        runKey: a.runKey,
        status: a.status,
        completeness: a.completeness,
        collateralStatus: a.collateralStatus,
        dataMode: a.dataMode,
        assessmentQuantity: a.assessmentQuantity,
        outputMint: a.outputMint,
        referencePriceUsd: a.referencePriceUsd,
        marketValueUsd: a.marketValueUsd,
        quoteOutputAmount: a.quoteOutputAmount,
        quoteOutputUsd: a.quoteOutputUsd,
        quoteProvider: a.quoteProvider,
        quoteObservedAt: a.quoteObservedAt,
        methodologyVersion: a.methodologyVersion,
        canonicalizationVersion: a.canonicalizationVersion,
        assessedAt: a.assessedAt,
        inputSnapshot: a.inputSnapshot,
        resultSnapshot: a.resultSnapshot,
        dataQuality: a.dataQuality,
        reportHash: a.reportHash,
      })
      .returning({ id: assessments.id });
    if (!row) throw new Error("Assessment insert returned no row.");

    if (a.evidence.length > 0) {
      await tx.insert(providerEvidence).values(
        a.evidence.map((e) => ({
          assessmentId: row.id,
          sequence: e.sequence,
          provider: e.provider,
          host: e.host,
          endpoint: e.endpoint,
          requestFingerprint: e.requestFingerprint,
          httpStatus: e.httpStatus,
          bodySha256: e.bodySha256,
          body: e.body,
          fetchedAt: new Date(e.fetchedAt),
          environment: e.environment,
          ingestionSource: e.ingestionSource,
          signingKey: e.signingKey,
          signature: e.signature,
        })),
      );
    }
    if (a.scenarios.length > 0) {
      await tx.insert(assessmentScenarios).values(a.scenarios.map((s) => ({ ...s, assessmentId: row.id, assumptions: s.assumptions })));
    }
    if (a.pools.length > 0) {
      await tx.insert(poolSnapshots).values(
        a.pools.map((p) => ({
          assetId: a.assetId,
          assessmentId: row.id,
          poolAddress: p.poolAddress,
          dexId: p.dexId,
          poolName: p.poolName,
          baseMint: p.baseMint,
          quoteMint: p.quoteMint,
          tokenPriceUsd: p.tokenPriceUsd,
          reserveInUsd: p.reserveInUsd,
          volume24hUsd: p.volume24hUsd,
          transactions24h: p.transactions24h,
          poolCreatedAt: p.poolCreatedAt,
          included: p.included,
          exclusionCodes: p.exclusionCodes,
          fetchedAt: p.fetchedAt,
        })),
      );
    }
    await tx.insert(marketSnapshots).values({
      assetId: a.assetId,
      assessmentId: row.id,
      provider: a.market.provider,
      endpoint: a.market.endpoint,
      priceUsd: a.market.priceUsd,
      marketCapUsd: a.market.marketCapUsd,
      fdvUsd: a.market.fdvUsd,
      totalReserveUsd: a.market.totalReserveUsd,
      volume24hUsd: a.market.volume24hUsd,
      fetchedAt: a.market.fetchedAt,
    });
    for (const c of a.collateral) {
      await tx
        .insert(collateralListings)
        .values({ assetId: a.assetId, ...c, createdAt: new Date(), updatedAt: new Date(), checkedAt: c.checkedAt })
        .onConflictDoUpdate({
          target: [collateralListings.assetId, collateralListings.protocolName, collateralListings.marketId],
          set: {
            status: c.status,
            reasonCode: c.reasonCode,
            reviewNote: c.reviewNote,
            evidenceType: c.evidenceType,
            evidenceUrl: c.evidenceUrl,
            evidenceReference: c.evidenceReference,
            verifiedAt: c.verifiedAt,
            checkedAt: c.checkedAt,
            updatedAt: new Date(),
          },
        });
    }
    return row.id;
  });
}

/** Evidence rows as stored. Each row is converted back to the record shape the gate verifies. */
export async function findEvidenceForAssessment(db: Db, assessmentId: string): Promise<EvidenceRecord[]> {
  const rows = await db.select().from(providerEvidence).where(eq(providerEvidence.assessmentId, assessmentId)).orderBy(providerEvidence.sequence);
  return rows.map((r) => ({
    sequence: r.sequence,
    provider: r.provider,
    host: r.host,
    endpoint: r.endpoint,
    requestFingerprint: r.requestFingerprint,
    httpStatus: r.httpStatus,
    bodySha256: r.bodySha256,
    body: r.body,
    fetchedAt: r.fetchedAt.toISOString(),
    environment: r.environment,
    ingestionSource: r.ingestionSource,
    signingKey: r.signingKey,
    signature: r.signature,
  }));
}

export async function findAssessmentByPublicId(db: Db, publicId: string) {
  const [row] = await db.select().from(assessments).where(eq(assessments.publicId, publicId)).limit(1);
  return row ?? null;
}

export async function findLatestAssessmentForAsset(db: Db, assetId: string) {
  const [row] = await db
    .select()
    .from(assessments)
    .where(eq(assessments.assetId, assetId))
    .orderBy(desc(assessments.createdAt))
    .limit(1);
  return row ?? null;
}

export async function findAttestationForAssessment(db: Db, assessmentId: string) {
  const [row] = await db.select().from(attestations).where(eq(attestations.assessmentId, assessmentId)).limit(1);
  return row ?? null;
}

export async function countRows(db: Db): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const [name, table] of [
    ["assets", assets],
    ["refresh_runs", refreshRuns],
    ["assessments", assessments],
    ["attestations", attestations],
  ] as const) {
    const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(table);
    out[name] = Number(r?.n ?? 0);
  }
  return out;
}
