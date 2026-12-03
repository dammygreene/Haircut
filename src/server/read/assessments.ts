import "server-only";
import { desc, eq, sql } from "drizzle-orm";
import type { Db } from "@/server/db/client";
import { assessments, assets, attestations, providerEvidence } from "@/server/db/schema";
import { findEvidenceForAssessment } from "@/server/db/repo";
import { getAttestationView, recomputeDigest } from "@/server/attestation/service";
import type { RiskResult, ScenarioResult } from "@/domain/engine";
import type { CollateralClassification } from "@/domain/collateral";
import {
  type AssessmentSummary,
  type AttestationState,
  type CollateralStatus,
  type CollateralView,
  type DataMode,
  type PoolView,
  type ScenarioView,
} from "@/lib/view-model";

/**
 * Read model over the stored assessments. Every value is copied from the immutable snapshots the
 * refresh pipeline wrote. Nothing here calls a provider or runs the risk engine.
 */

type Row = typeof assessments.$inferSelect;
type AssetRow = typeof assets.$inferSelect;

export interface EvidenceView {
  sequence: number;
  provider: string;
  host: string;
  endpoint: string;
  httpStatus: number;
  fetchedAt: string;
  ingestionSource: string;
  bodySha256Prefix: string;
}

export interface ProviderCallView {
  name: string;
  ok: boolean;
  code: string | null;
  fetchedAt: string | null;
}

export interface AssessmentDetail {
  summary: AssessmentSummary;
  pools: PoolView[];
  collateralMarkets: CollateralView[];
  evidence: EvidenceView[];
  providerCalls: ProviderCallView[];
  dataNotes: string[];
  depthDefinition: string;
  priceCheck: { status: string; poolMedianPriceUsd: string | null; divergencePct: string | null };
  reportHash: string;
  reportHashCheck: "matches" | "mismatch";
  attestation: { state: AttestationState; transactionSignature: string | null; cluster: string | null; slot: number | null; confirmedAt: string | null; verificationCheckedAt: string | null; checks: { name: string; ok: boolean; detail: string }[] };
  history: { publicId: string; assessedAt: string; status: string; dataMode: DataMode; completeness: string }[];
  assessedAtIso: string;
}

const isRiskResult = (v: unknown): v is RiskResult => typeof v === "object" && v !== null && "scenarios" in v;

function mapScenario(s: ScenarioResult): ScenarioView {
  return {
    key: s.key,
    name: s.name,
    status: s.status,
    priceShockPct: s.priceShockPct,
    liquidityReductionPct: s.liquidityReductionPct,
    recoveryUsd: s.recoveryUsd,
    recoveryPct: s.recoveryPct,
    haircutPct: s.haircutPct,
    baseSource: s.baseSource,
    reason: s.reason,
    assumptions: s.assumptions,
  };
}

function primaryCollateral(inputs: unknown): { status: CollateralStatus; protocol: string | null; maxLtv: string | null; classification: CollateralClassification | null } {
  const primary = (inputs as { collateral?: { primary?: CollateralClassification } } | null)?.collateral?.primary ?? null;
  if (!primary) return { status: "NOT_VERIFIED", protocol: null, maxLtv: null, classification: null };
  return { status: primary.status, protocol: primary.protocol, maxLtv: primary.maxLtv, classification: primary };
}

function attestationStateOf(row: { status: string } | undefined): AttestationState {
  if (!row) return "NOT_PUBLISHED";
  if (row.status === "verified") return "ONCHAIN VERIFIED";
  if (row.status === "failed") return "FAILED";
  return "PENDING";
}

/** Maps one assessment row (plus its asset and counts) to the summary the UI shows. */
export function toSummary(a: Row, asset: AssetRow, evidenceCount: number, attestationState: AttestationState): AssessmentSummary {
  const result = (a.resultSnapshot as { riskResult?: unknown } | null)?.riskResult;
  const risk: RiskResult | null = isRiskResult(result) ? result : null;
  const inputs = a.inputSnapshot as { riskInput?: { quantity?: string } } | null;
  const collateral = primaryCollateral(a.inputSnapshot);
  const quote = risk?.quote;
  const depth = risk?.depth;
  return {
    publicId: a.publicId,
    mint: asset.mintAddress,
    symbol: asset.symbol,
    name: asset.name,
    assessedAt: a.assessedAt.toISOString(),
    status: a.status,
    completeness: a.completeness,
    completenessReasons: risk?.completeness.reasons ?? [],
    collateralStatus: collateral.status,
    collateralProtocol: collateral.protocol,
    collateralMaxLtv: collateral.maxLtv,
    dataMode: a.dataMode,
    quantity: risk?.quantity ?? inputs?.riskInput?.quantity ?? "",
    referencePriceUsd: risk?.referencePriceUsd ?? a.referencePriceUsd ?? null,
    marketValueUsd: risk?.marketValueUsd ?? a.marketValueUsd ?? null,
    quote: {
      status: quote?.status ?? "unavailable",
      reasonCode: quote?.reasonCode ?? null,
      reasonMessage: quote?.reasonMessage ?? null,
      recoveryUsd: quote?.recoveryUsd ?? null,
      haircutPct: quote?.haircutPct ?? null,
      priceImpactPct: quote?.priceImpactPct ?? null,
      routeLabels: quote?.routeLabels ?? [],
    },
    scenarios: (risk?.scenarios ?? []).map(mapScenario),
    depth: {
      proxyUsd: depth?.proxyUsd ?? null,
      poolName: depth?.poolName ?? null,
      sharePct: depth?.sharePct ?? null,
      includedPoolCount: depth?.includedPoolCount ?? 0,
      excludedPoolCount: depth?.excludedPoolCount ?? 0,
    },
    flags: risk?.flags ?? [],
    attestationState,
    evidenceCount,
    methodologyVersion: a.methodologyVersion,
    canonicalizationVersion: a.canonicalizationVersion,
  };
}

async function loadRows(db: Db) {
  const rows = await db
    .select({ a: assessments, asset: assets })
    .from(assessments)
    .innerJoin(assets, eq(assets.id, assessments.assetId))
    .orderBy(desc(assessments.assessedAt));
  const counts = await db
    .select({ id: providerEvidence.assessmentId, n: sql<number>`count(*)::int` })
    .from(providerEvidence)
    .groupBy(providerEvidence.assessmentId);
  const countById = new Map(counts.map((c) => [c.id, Number(c.n)]));
  const atts = await db.select({ assessmentId: attestations.assessmentId, status: attestations.status }).from(attestations);
  const attById = new Map(atts.map((x) => [x.assessmentId, { status: x.status }]));
  return rows.map(({ a, asset }) => ({
    row: a,
    asset,
    summary: toSummary(a, asset, countById.get(a.id) ?? 0, attestationStateOf(attById.get(a.id))),
  }));
}

/** Every stored assessment, newest first. */
export async function loadAllSummaries(db: Db): Promise<AssessmentSummary[]> {
  return (await loadRows(db)).map((r) => r.summary);
}

/** The newest assessment for each asset. This is the view the leaderboard and overview use. */
export async function loadLatestSummaries(db: Db): Promise<AssessmentSummary[]> {
  const seen = new Set<string>();
  const out: AssessmentSummary[] = [];
  for (const r of await loadRows(db)) {
    if (seen.has(r.asset.mintAddress)) continue;
    seen.add(r.asset.mintAddress);
    out.push(r.summary);
  }
  return out;
}

export async function loadLatestForMint(db: Db, mint: string): Promise<AssessmentSummary | null> {
  return (await loadLatestSummaries(db)).find((s) => s.mint === mint) ?? null;
}

export async function loadDetail(db: Db, publicId: string): Promise<AssessmentDetail | null> {
  const rows = await loadRows(db);
  const hit = rows.find((r) => r.row.publicId === publicId);
  if (!hit) return null;
  const { row, summary } = hit;
  const risk = isRiskResult((row.resultSnapshot as { riskResult?: unknown } | null)?.riskResult)
    ? ((row.resultSnapshot as { riskResult: RiskResult }).riskResult)
    : null;
  const inputs = row.inputSnapshot as {
    collateral?: { markets?: CollateralClassification[] };
    providerCalls?: Array<{ name: string; ok: boolean; code: string | null; fetchedAt: string | null }>;
  };
  const stored = await findEvidenceForAssessment(db, row.id);
  const attView = await getAttestationView(db, publicId);
  const history = rows
    .filter((r) => r.asset.id === hit.asset.id)
    .map((r) => ({ publicId: r.row.publicId, assessedAt: r.row.assessedAt.toISOString(), status: r.row.status, dataMode: r.row.dataMode, completeness: r.row.completeness }));
  const recomputed = recomputeDigest(row);

  return {
    summary,
    pools: (risk?.pools ?? []).map((p) => ({
      name: p.name,
      dexId: p.dexId,
      address: p.address,
      included: p.included,
      reserveUsd: p.reserveUsd,
      volume24hUsd: p.volume24hUsd,
      poolCreatedAt: p.poolCreatedAt,
      exclusionReasons: p.exclusionReasons ?? [],
    })),
    collateralMarkets: (inputs.collateral?.markets ?? []).map((c) => ({
      status: c.status,
      protocol: c.protocol,
      maxLtv: c.maxLtv,
      reasonCode: c.reasonCode,
      reviewNote: c.reviewNote,
      evidenceUrl: c.evidenceUrl,
      evidenceReference: c.evidenceReference,
      checkedAt: c.checkedAt,
    })),
    evidence: stored.map((e) => ({
      sequence: e.sequence,
      provider: e.provider,
      host: e.host,
      endpoint: e.endpoint,
      httpStatus: e.httpStatus,
      fetchedAt: e.fetchedAt,
      ingestionSource: e.ingestionSource,
      bodySha256Prefix: e.bodySha256.slice(0, 12),
    })),
    providerCalls: (inputs.providerCalls ?? []).map((c) => ({ name: c.name, ok: c.ok, code: c.code, fetchedAt: c.fetchedAt })),
    dataNotes: risk?.notes ?? [],
    depthDefinition: risk?.depth.definition ?? "",
    priceCheck: {
      status: risk?.priceCheck.status ?? "unavailable",
      poolMedianPriceUsd: risk?.priceCheck.poolMedianPriceUsd ?? null,
      divergencePct: risk?.priceCheck.divergencePct ?? null,
    },
    reportHash: row.reportHash,
    reportHashCheck: recomputed === row.reportHash ? "matches" : "mismatch",
    attestation: {
      state: attView?.state ?? "NOT_PUBLISHED",
      transactionSignature: attView?.transactionSignature ?? null,
      cluster: attView?.cluster ?? null,
      slot: attView?.slot ?? null,
      confirmedAt: attView?.confirmedAt ?? null,
      verificationCheckedAt: attView?.verificationCheckedAt ?? null,
      checks: attView?.checks ?? [],
    },
    history,
    assessedAtIso: row.assessedAt.toISOString(),
  };
}

export interface Overview {
  assessedAssets: number;
  verifiedCollateral: number;
  completeAssessments: number;
  attestedVerified: number;
  latestAssessedAt: string | null;
  dataModes: { live: number; recorded: number };
  medianSevereHaircutPct: string | null;
  highestSevere: AssessmentSummary[];
}

export function overviewOf(latest: AssessmentSummary[]): Overview {
  const severe = latest
    .map((s) => ({ s, v: Number(s.scenarios.find((x) => x.key === "severe")?.haircutPct) }))
    .filter((x) => Number.isFinite(x.v))
    .sort((a, b) => b.v - a.v);
  const sorted = severe.map((x) => x.v).sort((a, b) => a - b);
  const median =
    sorted.length === 0
      ? null
      : sorted.length % 2 === 1
        ? sorted[(sorted.length - 1) / 2]!
        : (sorted[sorted.length / 2 - 1]! + sorted[sorted.length / 2]!) / 2;
  const times = latest.map((s) => Date.parse(s.assessedAt)).filter(Number.isFinite);
  return {
    assessedAssets: latest.length,
    verifiedCollateral: latest.filter((s) => s.collateralStatus === "VERIFIED_ACCEPTED").length,
    completeAssessments: latest.filter((s) => s.status === "complete").length,
    attestedVerified: latest.filter((s) => s.attestationState === "ONCHAIN VERIFIED").length,
    latestAssessedAt: times.length ? new Date(Math.max(...times)).toISOString() : null,
    dataModes: {
      live: latest.filter((s) => s.dataMode === "live").length,
      recorded: latest.filter((s) => s.dataMode === "recorded").length,
    },
    medianSevereHaircutPct: median === null ? null : median.toFixed(4),
    highestSevere: severe.slice(0, 3).map((x) => x.s),
  };
}
