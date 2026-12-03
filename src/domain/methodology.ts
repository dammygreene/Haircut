/**
 * Methodology configuration, version 0.1.0.
 *
 * Every constant that affects a recovery figure lives here. The methodology page renders these
 * values directly, so the published assumptions and the calculations cannot drift apart.
 * Changing any value that changes an output requires a new METHODOLOGY_VERSION.
 */

export const METHODOLOGY_VERSION = "0.1.0";
export const METHODOLOGY_LAST_UPDATED = "2026-12-03";
export const CANONICALIZATION_VERSION = "haircut-canon-2";

export const SOLANA_MINTS = {
  SOL: "So11111111111111111111111111111111111111112",
  USDC: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  USDT: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
} as const;

/** Output assets the quote service may request. Decimals are fixed here, not taken from callers. */
export const OUTPUT_ASSETS = [
  { symbol: "USDC", mint: SOLANA_MINTS.USDC, decimals: 6 },
] as const;

export const DEFAULT_OUTPUT_MINT = SOLANA_MINTS.USDC;

/** Reference counterparts used to judge whether a pool is a relevant price and depth source. */
export const REFERENCE_QUOTE_MINTS: readonly string[] = [
  SOLANA_MINTS.SOL,
  SOLANA_MINTS.USDC,
  SOLANA_MINTS.USDT,
];

export const METHODOLOGY = {
  version: METHODOLOGY_VERSION,
  lastUpdated: METHODOLOGY_LAST_UPDATED,
  canonicalizationVersion: CANONICALIZATION_VERSION,

  /** Leaderboard "standard" assessment size, in USD of market value at the reference price. */
  standardNotionalUsd: "100000",

  pools: {
    /** Pools younger than this are excluded: new pools report unreliable reserve estimates. */
    minAgeDays: 7,
    /** A pool price further than this from the reserve-weighted median is an outlier. */
    outlierPct: "10",
  },

  reference: {
    /** Divergence between the CoinGecko token price and the pool median above this lowers quality. */
    maxDivergencePct: "5",
    /** Freshness thresholds for LIVE DATA labels, in seconds. */
    priceFreshSeconds: 60,
    poolFreshSeconds: 120,
    quoteFreshSeconds: 20,
  },

  depth: {
    /** Floor applied to the depth proxy so tiny pools do not produce division blow-ups. */
    minimumDepthUsd: "10000",
    definition:
      "Depth proxy = the reserve_in_usd of the largest included pool for this asset. It is an estimated pool-depth proxy supplied by CoinGecko, not a measure of executable sell-side liquidity.",
  },

  impact: {
    /** i(MV, D) = min(maxImpact, coefficient * (MV / max(D, minimumDepthUsd)) ^ exponent) */
    coefficient: "0.5",
    exponent: "1",
    maxImpact: "0.95",
    definition:
      "Modelled execution impact as a fraction of value. Used to estimate a base recovery when no quote is available, and the extra impact when the liquidity reduction shrinks the depth proxy.",
  },

  volatility: {
    interval: "day",
    candles: 30,
    minCandles: 7,
    annualisationDays: 365,
  },

  /** Default scenarios shown on every assessment. These are illustrative settings, not forecasts. */
  scenarios: [
    {
      key: "standard",
      label: "Standard (current observation)",
      priceShockPct: "0",
      liquidityReductionPct: "0",
    },
    {
      key: "moderate",
      label: "Moderate stress",
      priceShockPct: "10",
      liquidityReductionPct: "25",
    },
    {
      key: "severe",
      label: "Severe stress",
      priceShockPct: "25",
      liquidityReductionPct: "50",
    },
  ] as const,

  limits: {
    maxQuantityTokensDp: 9,
    maxQuantityDigits: 25,
    maxNotionalUsd: "1000000000",
    maxDebtUsd: "1000000000000",
    maxShockPct: "100",
    maxLiquidityReductionPct: "100",
    maxCustomScenarios: 2,
  },
} as const;

export type ScenarioKey = "standard" | "moderate" | "severe" | "custom";

export interface ScenarioSpec {
  key: ScenarioKey;
  label: string;
  priceShockPct: string;
  liquidityReductionPct: string;
}

export function defaultScenarios(): ScenarioSpec[] {
  return METHODOLOGY.scenarios.map((s) => ({
    key: s.key,
    label: s.label,
    priceShockPct: s.priceShockPct,
    liquidityReductionPct: s.liquidityReductionPct,
  }));
}
