import "server-only";
import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Db } from "@/server/db/client";
import { assessments } from "@/server/db/schema";
import {
  attachAssetToRun,
  beginRefreshRun,
  finishRefreshRun,
  insertAssessment,
  upsertAsset,
  type AssessmentInsert,
} from "@/server/db/repo";
import type { CoinGeckoClient } from "@/server/providers/coingecko";
import { summarize, type EvidenceCollector, type EvidenceRecord } from "@/server/provenance/collector";
import { ProviderError } from "@/server/providers/http";
import type { JupiterQuote } from "@/server/providers/jupiter";
import { classifyCollateral, type CollateralClassification, type CollateralSource, type ManualReview } from "@/domain/collateral";
import { runRiskEngine, RiskInputError, type RiskResult } from "@/domain/engine";
import { evaluatePools } from "@/domain/pools";
import { CANONICALIZATION_VERSION, METHODOLOGY, OUTPUT_ASSETS, SOLANA_MINTS } from "@/domain/methodology";
import { assessmentDigest } from "@/domain/report";
import { D } from "@/domain/numeric";
import type { CandleInput, PoolInput, QuoteInput } from "@/domain/types";
import { MANUAL_REVIEWS, curatedAssetByMint } from "@/server/collateral/registry";
import {
  buildRiskInput,
  mapCandles,
  mapPools,
  mapToken,
  plainDecimal,
  quoteFromJupiter,
  rawAmountFor,
  standardQuantity,
  unavailableQuote,
  type TokenFacts,
} from "@/server/pipeline/mapping";

/**
 * Refresh pipeline: idempotent run -> fetch -> normalise -> risk engine -> persist.
 *
 * Provider failures are recorded per call and never converted into values. A run ends in one of
 * three ways: an immutable assessment (complete or incomplete), a recorded failure with no
 * assessment, or a reused result for a key that already finished.
 */

/**
 * Data mode is derived from the evidence, never supplied by the caller. "live" only when the
 * collector's ingestion source is live-http.
 */
export type DataMode = "live" | "recorded";

export function dataModeFor(collector: EvidenceCollector): DataMode {
  return collector.ingestionSource === "live-http" ? "live" : "recorded";
}

export interface PipelineSources {
  /** The single-run evidence collector. Every client in this object must capture into it. */
  evidence: EvidenceCollector;
  coingecko: CoinGeckoClient;
  quote: (args: { inputMint: string; outputMint: string; amountRaw: string }) => Promise<JupiterQuote>;
  /** Returns one collateral source per curated market. */
  collateral: () => Promise<CollateralSource[]>;
  /** Curated WATCHLIST reviews. Defaults to the registry; injectable so the review path can be tested. */
  manualReviews?: Readonly<Record<string, ManualReview>>;
}

export interface ProviderCall {
  name: string;
  endpoint: string;
  ok: boolean;
  code: string | null;
  message: string | null;
  fetchedAt: string | null;
}

export type RefreshOutcome =
  | { kind: "assessed"; reused: boolean; runId: string; assessmentId: string; publicId: string; status: "complete" | "incomplete" }
  | { kind: "failed"; runId: string; errorCode: string; message: string };

export class UnknownAssetError extends Error {
  constructor(mint: string) {
    super(`Mint ${mint} is not in the curated asset registry.`);
    this.name = "UnknownAssetError";
  }
}

const PUBLIC_ID_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // 32 symbols: 256 % 32 == 0, so no bias

export function newPublicId(): string {
  let out = "";
  for (const b of randomBytes(10)) out += PUBLIC_ID_ALPHABET[b % 32];
  return out;
}

const EP = {
  token: "onchain/networks/solana/tokens/{mint}",
  pools: "onchain/networks/solana/tokens/{mint}/pools",
  ohlcv: "onchain/networks/solana/pools/{pool}/ohlcv/day",
  price: "onchain/simple/networks/solana/token_price/{usdc}",
  quote: "swap/v2/order (quote-only, no taker)",
} as const;

function failureCall(name: string, endpoint: string, err: unknown): ProviderCall {
  if (err instanceof ProviderError) return { name, endpoint, ok: false, code: err.code, message: err.message, fetchedAt: null };
  return { name, endpoint, ok: false, code: "INTERNAL", message: "Unexpected error while calling the provider.", fetchedAt: null };
}

/** Status priority when an asset is listed in several markets. */
const PRIORITY: Record<CollateralClassification["status"], number> = {
  VERIFIED_ACCEPTED: 4,
  WATCHLIST: 3,
  DELISTED_OR_DISABLED: 2,
  NOT_VERIFIED: 1,
};

export function pickPrimaryCollateral(list: CollateralClassification[]): CollateralClassification {
  return [...list].sort((a, b) => PRIORITY[b.status] - PRIORITY[a.status])[0]!;
}

/** Insert input without the evidence, which the pipeline attaches from the collector. */
type AssessmentValues = Omit<AssessmentInsert, "evidence">;

export async function refreshAsset(
  db: Db,
  sources: PipelineSources,
  args: { mint: string; runKey: string; now?: () => Date },
): Promise<RefreshOutcome> {
  if (!curatedAssetByMint(args.mint)) throw new UnknownAssetError(args.mint);
  const now = args.now ?? (() => new Date());
  sources.evidence.claim();
  const mode = dataModeFor(sources.evidence);

  // 1. Idempotency first: a finished key returns its assessment with no provider call.
  const begun = await beginRefreshRun(db, { mint: args.mint, runKey: args.runKey, dataMode: mode, now: now() });
  if (begun.kind === "reused") {
    return {
      kind: "assessed",
      reused: true,
      runId: begun.runId,
      assessmentId: begun.assessmentId,
      publicId: await publicIdOf(db, begun.assessmentId),
      status: begun.status === "succeeded" ? "complete" : "incomplete",
    };
  }
  const runId = begun.runId;
  const calls: ProviderCall[] = [];
  const fail = async (code: string, message: string): Promise<RefreshOutcome> => {
    await finishRefreshRun(db, runId, { status: "failed", providerStatus: calls, errorCode: code, now: now() });
    return { kind: "failed", runId, errorCode: code, message };
  };

  try {
    // 2. Token metadata: name, decimals, reference price.
    let token: TokenFacts;
    let referenceFetchedAt: string;
    try {
      const res = await sources.coingecko.token(args.mint);
      token = mapToken(args.mint, res.raw);
      referenceFetchedAt = res.fetchedAt;
      calls.push({ name: "coingecko.token", endpoint: EP.token, ok: true, code: null, message: null, fetchedAt: res.fetchedAt });
    } catch (err) {
      const c = failureCall("coingecko.token", EP.token, err);
      calls.push(c);
      return fail(c.code ?? "INTERNAL", c.message ?? "Token data unavailable.");
    }
    if (!Number.isInteger(token.decimals) || token.decimals < 0 || token.decimals > 18) {
      return fail("DECIMALS_MISSING", "The provider did not return a usable token decimals value.");
    }
    if (!token.priceUsd) {
      return fail("NO_REFERENCE_PRICE", "CoinGecko returned no usable price, so market value cannot be calculated. Nothing was stored.");
    }
    const quantity = standardQuantity(token.priceUsd, token.decimals);
    if (!quantity) return fail("QUANTITY_UNAVAILABLE", "The standard quantity could not be derived from the reference price.");

    const asset = await upsertAsset(db, {
      mint: args.mint,
      name: token.name,
      symbol: token.symbol,
      decimals: token.decimals,
      imageUrl: token.imageUrl,
      coingeckoCoinId: token.coingeckoCoinId,
      metadataSource: "CoinGecko onchain token endpoint",
      metadataObservedAt: null,
    });
    await attachAssetToRun(db, runId, asset.id);

    // 3. Pools, then the depth pool's daily candles.
    const dataNotes: string[] = [];
    let pools: PoolInput[] = [];
    try {
      const res = await sources.coingecko.tokenPools(args.mint);
      pools = mapPools(res.pools, res.fetchedAt, EP.pools);
      calls.push({ name: "coingecko.token.pools", endpoint: EP.pools, ok: true, code: null, message: null, fetchedAt: res.fetchedAt });
    } catch (err) {
      const c = failureCall("coingecko.token.pools", EP.pools, err);
      calls.push(c);
      dataNotes.push(`Pool list unavailable (${c.code}). No pool depth or pool price check is available.`);
    }

    const assessedAtDate = now();
    const assessedAt = assessedAtDate.toISOString();
    const evaluation = evaluatePools(args.mint, pools, assessedAt);

    let volatility: { poolAddress: string; candles: CandleInput[]; fetchedAt: string; endpoint: string } | null = null;
    if (evaluation.depthPool) {
      const addr = evaluation.depthPool.address;
      try {
        const res = await sources.coingecko.poolOhlcvDaily(addr, METHODOLOGY.volatility.candles);
        const mapped = mapCandles(res.rows);
        if (mapped.dropped > 0) dataNotes.push(`${mapped.dropped} malformed OHLCV row(s) from the provider were dropped.`);
        volatility = { poolAddress: addr, candles: mapped.candles, fetchedAt: res.fetchedAt, endpoint: EP.ohlcv };
        calls.push({ name: "coingecko.pool.ohlcv", endpoint: EP.ohlcv, ok: true, code: null, message: null, fetchedAt: res.fetchedAt });
      } catch (err) {
        const c = failureCall("coingecko.pool.ohlcv", EP.ohlcv, err);
        calls.push(c);
        dataNotes.push(`Daily price history for the depth pool unavailable (${c.code}); volatility is not shown.`);
      }
    } else {
      dataNotes.push("No pool passed the inclusion policy, so there is no depth pool and no price history.");
    }

    // 4. USDC reference price (quote output is valued with it, never assumed to be $1).
    let outputPriceUsd: string | null = null;
    let outputFetchedAt = assessedAt;
    try {
      const res = await sources.coingecko.simplePrices([SOLANA_MINTS.USDC]);
      outputPriceUsd = plainDecimal(res.prices[SOLANA_MINTS.USDC] ?? null);
      outputFetchedAt = res.fetchedAt;
      calls.push({ name: "coingecko.simple.price", endpoint: EP.price, ok: true, code: null, message: null, fetchedAt: res.fetchedAt });
      if (!outputPriceUsd) dataNotes.push("USDC reference price missing from the provider response; quote output cannot be valued in USD.");
    } catch (err) {
      const c = failureCall("coingecko.simple.price", EP.price, err);
      calls.push(c);
      dataNotes.push(`USDC reference price unavailable (${c.code}); quote output cannot be valued in USD.`);
    }

    // 5. Quote-only route for the exact standard quantity. Never a transaction.
    const outputDecimals = OUTPUT_ASSETS[0].decimals;
    const amountRaw = rawAmountFor(quantity, token.decimals);
    let quote: QuoteInput;
    if (args.mint === SOLANA_MINTS.USDC) {
      quote = unavailableQuote(args.mint, SOLANA_MINTS.USDC, null, "SAME_ASSET", "The assessed asset is the output asset, so no swap quote applies.", assessedAt);
    } else {
      try {
        const q = await sources.quote({ inputMint: args.mint, outputMint: SOLANA_MINTS.USDC, amountRaw });
        quote = quoteFromJupiter(q, args.mint, SOLANA_MINTS.USDC, amountRaw, outputDecimals);
        calls.push({ name: "jupiter.quote", endpoint: EP.quote, ok: true, code: null, message: null, fetchedAt: q.fetchedAt });
      } catch (err) {
        const c = failureCall("jupiter.quote", EP.quote, err);
        calls.push(c);
        quote = unavailableQuote(args.mint, SOLANA_MINTS.USDC, amountRaw, c.code ?? "INTERNAL", c.message ?? "Quote unavailable.", assessedAt);
      }
    }

    // 6. Collateral evidence. A failed source is recorded and classified NOT_VERIFIED.
    const markets = await sources.collateral();
    const reviews = sources.manualReviews ?? MANUAL_REVIEWS;
    for (const src of markets) {
      calls.push({
        name: "collateral.kamino.reserves",
        endpoint: src.endpoint,
        ok: src.ok,
        code: src.ok ? null : src.code,
        message: src.ok ? null : src.message,
        fetchedAt: src.fetchedAt,
      });
    }
    const collateralList = markets.length > 0
      ? markets.map((src) => classifyCollateral(args.mint, src, reviews[args.mint] ?? null))
      : [classifyCollateral(args.mint, null, reviews[args.mint] ?? null)];
    const primary = pickPrimaryCollateral(collateralList);

    // 7. Risk engine (pure).
    const riskInput = buildRiskInput({
      assessedAt,
      token,
      quantity,
      referenceFetchedAt,
      referenceEndpoint: EP.token,
      pools,
      outputPriceUsd,
      outputFetchedAt,
      outputEndpoint: EP.price,
      quote,
      volatility,
      dataNotes,
    });
    let result: RiskResult;
    try {
      result = runRiskEngine(riskInput);
    } catch (err) {
      if (err instanceof RiskInputError) return fail("ENGINE_INPUT_INVALID", err.message);
      throw err;
    }
    if (result.marketValueUsd === null) return fail("NO_MARKET_VALUE", "Market value could not be computed. Nothing was stored.");

    // 8. Status. Complete needs HIGH completeness, a usable quote and no provider failures.
    // An unavailable quote is an incomplete input, so it is excluded from providerFailures here.
    const providerFailures = calls.filter((c) => !c.ok && c.name !== "jupiter.quote");
    const quoteOk = quote.status === "ok";
    const status: "complete" | "incomplete" =
      result.completeness.level === "HIGH" && providerFailures.length === 0 && quoteOk ? "complete" : "incomplete";

    // 9. Canonical report and hash. The public ID is bound into the digest, so it is created first.
    const publicId = newPublicId();
    const evidence: EvidenceRecord[] = sources.evidence.drain();
    const inputs = {
      riskInput,
      collateral: { primary, markets: collateralList },
      providerCalls: calls,
      dataMode: mode,
      evidence: evidence.map(summarize),
    };
    const results = { riskResult: result };
    const classification = {
      status,
      dataMode: mode,
      completeness: result.completeness.level,
      collateralStatus: primary.status,
    };
    const reportHash = assessmentDigest({ publicId, assessedAt, classification, inputs, results });

    // 10. Persist the assessment and close the run in one transaction.
    const values: AssessmentValues = {
      publicId,
      assetId: asset.id,
      refreshRunId: runId,
      runKey: args.runKey,
      status,
      completeness: result.completeness.level,
      collateralStatus: primary.status,
      dataMode: mode,
      assessmentQuantity: quantity,
      outputMint: SOLANA_MINTS.USDC,
      referencePriceUsd: token.priceUsd,
      marketValueUsd: result.marketValueUsd,
      quoteOutputAmount: quoteOk ? D(quote.outputRawAmount as string).div(D(10).pow(outputDecimals)).toFixed() : null,
      quoteOutputUsd: result.quote.recoveryUsd,
      quoteProvider: quoteOk ? "Jupiter (quote-only)" : null,
      quoteObservedAt: quoteOk ? new Date(quote.source.fetchedAt) : null,
      methodologyVersion: METHODOLOGY.version,
      canonicalizationVersion: CANONICALIZATION_VERSION,
      assessedAt: assessedAtDate,
      inputSnapshot: inputs,
      resultSnapshot: results,
      dataQuality: {
        completeness: result.completeness,
        flags: result.flags,
        providerFailures: providerFailures.map((c) => ({ name: c.name, code: c.code })),
        dataMode: mode,
      },
      reportHash,
      scenarios: result.scenarios.map((s) => ({
        scenarioKey: s.key,
        status: s.status,
        reason: s.reason,
        priceShockPct: s.priceShockPct,
        liquidityReductionPct: s.liquidityReductionPct,
        additionalImpactPct: s.additionalImpactPct,
        recoveryUsd: s.recoveryUsd,
        recoveryPct: s.recoveryPct,
        haircutPct: s.haircutPct,
        debtShortfallUsd: s.debtShortfallUsd,
        label: "SIMULATED",
        assumptions: s.assumptions,
      })),
      pools: evaluation.decisions.map((d) => {
        const src = pools.find((p) => p.address === d.address);
        return {
          poolAddress: d.address,
          dexId: d.dexId,
          poolName: d.name,
          baseMint: src?.baseMint ?? null,
          quoteMint: src?.quoteMint ?? null,
          tokenPriceUsd: d.tokenPriceUsd,
          reserveInUsd: d.reserveUsd,
          volume24hUsd: d.volume24hUsd,
          transactions24h: d.transactions24h,
          poolCreatedAt: d.poolCreatedAt ? new Date(d.poolCreatedAt) : null,
          included: d.included,
          exclusionCodes: d.exclusionCodes,
          fetchedAt: assessedAtDate,
        };
      }),
      market: {
        provider: "coingecko",
        endpoint: EP.token,
        priceUsd: token.priceUsd,
        marketCapUsd: token.marketCapUsd,
        fdvUsd: token.fdvUsd,
        totalReserveUsd: token.totalReserveUsd,
        volume24hUsd: token.volume24hUsd,
        fetchedAt: new Date(referenceFetchedAt),
      },
      collateral: collateralList
        .filter((c) => c.protocol !== null)
        .map((c) => ({
          protocolName: c.protocol as string,
          marketId: c.marketId as string,
          status: c.status,
          reasonCode: c.reasonCode,
          reviewNote: c.reviewNote,
          evidenceType: c.evidenceType,
          evidenceUrl: c.evidenceUrl,
          evidenceReference: c.evidenceReference,
          verifiedAt: c.status === "VERIFIED_ACCEPTED" || c.status === "DELISTED_OR_DISABLED" ? new Date(c.checkedAt) : null,
          checkedAt: new Date(c.checkedAt),
        })),
    };
    const assessmentId = await insertAssessment(db, { ...values, evidence });
    await finishRefreshRun(db, runId, {
      status: status === "complete" ? "succeeded" : "incomplete",
      providerStatus: calls,
      errorCode: null,
      now: now(),
    });
    return { kind: "assessed", reused: false, runId, assessmentId, publicId, status };
  } catch {
    // Internal fault: record it, store nothing partial (the insert is a single transaction).
    await finishRefreshRun(db, runId, { status: "failed", providerStatus: calls, errorCode: "INTERNAL", now: now() }).catch(() => undefined);
    return { kind: "failed", runId, errorCode: "INTERNAL", message: "Refresh failed on an internal error. No assessment was stored." };
  }
}

async function publicIdOf(db: Db, assessmentId: string): Promise<string> {
  const [row] = await db.select({ publicId: assessments.publicId }).from(assessments).where(eq(assessments.id, assessmentId)).limit(1);
  return row?.publicId ?? "";
}
