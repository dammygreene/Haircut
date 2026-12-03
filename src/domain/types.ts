/**
 * Plain, JSON-serialisable types shared by the risk engine, the persistence layer and the UI.
 * Every number is a decimal string so snapshots survive JSON round trips without precision loss.
 */

import type { ScenarioKey } from "./methodology";

export type Freshness = "fresh" | "stale" | "unknown";

export type ProviderName = "coingecko" | "jupiter" | "solana_rpc" | "derived";

/** Provenance attached to every provider-sourced value. */
export interface SourceRef {
  provider: ProviderName;
  endpoint: string;
  /** Provider observation time. Null when the provider does not expose one. */
  observedAt: string | null;
  /** HAIRCUT fetch time, always present. */
  fetchedAt: string;
  /** Human-readable note about the timing, e.g. "Provider gave no observation time; fetch time used." */
  timingNote?: string;
}

export interface PoolInput {
  address: string;
  dexId: string | null;
  name: string | null;
  baseMint: string | null;
  quoteMint: string | null;
  reserveUsd: string | null;
  volume24hUsd: string | null;
  transactions24h: number | null;
  baseTokenPriceUsd: string | null;
  quoteTokenPriceUsd: string | null;
  poolCreatedAt: string | null;
  source: SourceRef;
}

export interface CandleInput {
  /** Unix seconds (open time). */
  time: number;
  open: string;
  high: string;
  low: string;
  close: string;
  volume: string;
}

export interface TradeSample {
  count: number;
  buys: number;
  sells: number;
  anomalous: number;
  lastTradeAt: string | null;
}

export interface QuoteInput {
  status: "ok" | "unavailable";
  /** Stable reason code when unavailable: NO_ROUTE, PROVIDER_ERROR, TIMEOUT, RATE_LIMITED, ... */
  reasonCode: string | null;
  reasonMessage: string | null;
  inputMint: string;
  outputMint: string;
  /** Raw base units actually requested (rounded down from the human quantity). */
  inputRawAmount: string | null;
  outputRawAmount: string | null;
  outputDecimals: number | null;
  /** Provider-reported price impact in percent. Null when not returned. */
  priceImpactPct: string | null;
  routeLabels: string[];
  requestId: string | null;
  source: SourceRef;
}

export interface OutputPriceInput {
  mint: string;
  symbol: string;
  priceUsd: string | null;
  source: SourceRef;
}

export interface ReferencePriceInput {
  priceUsd: string | null;
  source: SourceRef;
}

export interface VolatilityInput {
  interval: "day";
  poolAddress: string;
  /** Raw OHLCV rows as returned by the provider (order not guaranteed). Stored for reproducibility. */
  candles: CandleInput[];
  source: SourceRef;
}

export interface AssetIdentity {
  network: "solana";
  mint: string;
  symbol: string;
  name: string;
  decimals: number;
}

export interface ScenarioInput {
  key: ScenarioKey;
  label: string;
  priceShockPct: string;
  liquidityReductionPct: string;
}

/**
 * Complete, immutable input bundle for one assessment. Persisted as-is in `input_snapshot`.
 * The risk engine is a pure function of this object and the methodology version.
 */
export interface RiskInput {
  methodologyVersion: string;
  /** Evaluation time for freshness checks. Fixed per snapshot so the result is reproducible. */
  assessedAt: string;
  asset: AssetIdentity;
  quantity: string;
  reference: ReferencePriceInput;
  pools: PoolInput[];
  outputPrice: OutputPriceInput;
  quote: QuoteInput | null;
  volatility: VolatilityInput | null;
  trades: TradeSample | null;
  debtUsd: string | null;
  scenarios: ScenarioInput[];
  /** Input-level issues from the data pipeline, e.g. a failed endpoint. Human readable. */
  dataNotes: string[];
}
