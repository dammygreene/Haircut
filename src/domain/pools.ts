import { METHODOLOGY, REFERENCE_QUOTE_MINTS } from "./methodology";
import { D, type Dec, isPositiveFinite } from "./numeric";
import type { PoolInput } from "./types";

export interface PoolDecision {
  address: string;
  dexId: string | null;
  name: string | null;
  included: boolean;
  /** Empty when included. Stable codes, e.g. MINT_NOT_IN_PAIR, POOL_TOO_NEW, PRICE_OUTLIER. */
  exclusionCodes: string[];
  exclusionReasons: string[];
  /** The price of the assessed token in this pool, derived from the pool's own pair. */
  tokenPriceUsd: string | null;
  reserveUsd: string | null;
  volume24hUsd: string | null;
  transactions24h: number | null;
  poolCreatedAt: string | null;
}

export interface PoolEvaluation {
  decisions: PoolDecision[];
  included: PoolDecision[];
  /** Reserve-weighted median token price across included pools (robust reference). */
  weightedMedianPriceUsd: Dec | null;
  /** Largest included pool by reserve. Its reserve is the depth proxy. */
  depthPool: PoolDecision | null;
  depthProxyUsd: Dec | null;
  /** Share of total included reserve held by the depth pool, in percent. */
  depthPoolSharePct: Dec | null;
  totalIncludedReserveUsd: Dec | null;
}

/** Price of `mint` implied by one pool, using the pool's own quote for that token. */
export function tokenPriceFromPool(mint: string, pool: PoolInput): Dec | null {
  let raw: string | null = null;
  if (pool.baseMint === mint) raw = pool.baseTokenPriceUsd;
  else if (pool.quoteMint === mint) raw = pool.quoteTokenPriceUsd;
  if (raw === null) return null;
  const value = new D(raw);
  return isPositiveFinite(value) ? value : null;
}

function parsePositive(raw: string | null): Dec | null {
  if (raw === null) return null;
  const value = new D(raw);
  return isPositiveFinite(value) ? value : null;
}

/**
 * Weighted median: the price at which cumulative reserve weight first reaches half the total.
 * Robust to a single extreme price because it depends on ordering, not magnitude.
 */
export function weightedMedian(points: { price: Dec; weight: Dec }[]): Dec | null {
  if (points.length === 0) return null;
  const sorted = [...points].sort((a, b) => a.price.comparedTo(b.price));
  const total = sorted.reduce((acc, p) => acc.add(p.weight), D(0));
  const half = total.div(2);
  let running = D(0);
  for (const p of sorted) {
    running = running.add(p.weight);
    if (running.gte(half)) return p.price;
  }
  return sorted[sorted.length - 1]?.price ?? null;
}

/**
 * Apply the pool inclusion policy (07_RISK_METHODOLOGY.md section 3). Every exclusion carries a
 * reason so the UI can explain it. The function is pure: the same pools and time always give the
 * same decisions.
 */
export function evaluatePools(mint: string, pools: PoolInput[], assessedAtIso: string): PoolEvaluation {
  const assessedAt = Date.parse(assessedAtIso);
  const minAgeMs = METHODOLOGY.pools.minAgeDays * 24 * 60 * 60 * 1000;
  const outlierLimit = new D(METHODOLOGY.pools.outlierPct).div(100);

  const provisional = pools.map((pool) => {
    const codes: string[] = [];
    const reasons: string[] = [];
    const isBase = pool.baseMint === mint;
    const isQuote = pool.quoteMint === mint;
    const counterpart = isBase ? pool.quoteMint : isQuote ? pool.baseMint : null;

    if (!isBase && !isQuote) {
      codes.push("MINT_NOT_IN_PAIR");
      reasons.push("The pool's pair does not include this token mint.");
    } else if (counterpart === null || !REFERENCE_QUOTE_MINTS.includes(counterpart) || counterpart === mint) {
      codes.push("COUNTERPART_NOT_REFERENCE");
      reasons.push("Paired against a token other than SOL, USDC or USDT, so the USD price depends on a second thin market.");
    }

    const tokenPrice = tokenPriceFromPool(mint, pool);
    if (tokenPrice === null) {
      codes.push("PRICE_MISSING");
      reasons.push("The provider did not return a usable price for this token in this pool.");
    }

    const reserve = parsePositive(pool.reserveUsd);
    if (reserve === null) {
      codes.push("RESERVE_MISSING");
      reasons.push("Reserve estimate is missing or zero. Missing values are never treated as zero.");
    }

    if (pool.poolCreatedAt === null) {
      codes.push("POOL_AGE_UNKNOWN");
      reasons.push("Pool creation time was not provided, so the pool cannot be age-checked.");
    } else {
      const created = Date.parse(pool.poolCreatedAt);
      if (Number.isNaN(created)) {
        codes.push("POOL_AGE_UNKNOWN");
        reasons.push("Pool creation time could not be parsed.");
      } else if (assessedAt - created < minAgeMs) {
        codes.push("POOL_TOO_NEW");
        reasons.push(
          `Pool is younger than ${METHODOLOGY.pools.minAgeDays} days. New pools can report reserve estimates that are not reliable.`,
        );
      }
    }

    return { pool, codes, reasons, tokenPrice, reserve };
  });

  // Outlier check runs only over pools that passed every other rule.
  const passing = provisional.filter((p) => p.codes.length === 0 && p.tokenPrice !== null);
  const medianOfPassing = weightedMedian(
    passing.map((p) => ({ price: p.tokenPrice as Dec, weight: p.reserve as Dec })),
  );
  if (medianOfPassing !== null) {
    for (const p of passing) {
      const deviation = (p.tokenPrice as Dec).minus(medianOfPassing).abs().div(medianOfPassing);
      if (deviation.gt(outlierLimit)) {
        p.codes.push("PRICE_OUTLIER");
        p.reasons.push(
          `Pool price is more than ${METHODOLOGY.pools.outlierPct}% away from the reserve-weighted median of the other pools.`,
        );
      }
    }
  }

  const decisions: PoolDecision[] = provisional.map((p) => ({
    address: p.pool.address,
    dexId: p.pool.dexId,
    name: p.pool.name,
    included: p.codes.length === 0,
    exclusionCodes: p.codes,
    exclusionReasons: p.reasons,
    tokenPriceUsd: p.tokenPrice?.toFixed() ?? null,
    reserveUsd: p.reserve?.toFixed() ?? null,
    volume24hUsd: p.pool.volume24hUsd,
    transactions24h: p.pool.transactions24h,
    poolCreatedAt: p.pool.poolCreatedAt,
  }));

  const included = decisions.filter((d) => d.included);
  const finalPassing = provisional.filter((p) => p.codes.length === 0 && p.tokenPrice !== null);
  const weightedMedianPriceUsd = weightedMedian(
    finalPassing.map((p) => ({ price: p.tokenPrice as Dec, weight: p.reserve as Dec })),
  );

  let depthPool: PoolDecision | null = null;
  let totalIncludedReserveUsd: Dec | null = null;
  if (included.length > 0) {
    totalIncludedReserveUsd = included.reduce((acc, d) => acc.add(new D(d.reserveUsd as string)), D(0));
    depthPool = included.reduce((best, d) =>
      new D(d.reserveUsd as string).gt(new D(best.reserveUsd as string)) ? d : best,
    );
  }
  const depthProxyUsd = depthPool ? new D(depthPool.reserveUsd as string) : null;
  const depthPoolSharePct =
    depthProxyUsd && totalIncludedReserveUsd && totalIncludedReserveUsd.gt(0)
      ? depthProxyUsd.div(totalIncludedReserveUsd).mul(100)
      : null;

  return {
    decisions,
    included,
    weightedMedianPriceUsd,
    depthPool,
    depthProxyUsd,
    depthPoolSharePct,
    totalIncludedReserveUsd,
  };
}
