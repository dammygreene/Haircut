/**
 * Pure mapping from provider payloads to the domain input bundle. No I/O happens here, so every
 * rule (pool identity, quantity rounding, candle normalisation) is unit-tested with fixtures.
 */

import type { CoinGeckoPoolResource, CoinGeckoTokenResponse } from "@/server/providers/coingecko";
import type { JupiterQuote } from "@/server/providers/jupiter";
import type { CandleInput, PoolInput, QuoteInput, RiskInput, ScenarioInput, SourceRef } from "@/domain/types";
import { D, type Dec, floorToDecimals, humanToRawFloor, rawToHuman } from "@/domain/numeric";
import { METHODOLOGY, OUTPUT_ASSETS, SOLANA_MINTS, defaultScenarios } from "@/domain/methodology";

const SOLANA_PREFIX = "solana_";

export function stripNetwork(id: string | undefined | null): string | null {
  if (!id) return null;
  return id.startsWith(SOLANA_PREFIX) ? id.slice(SOLANA_PREFIX.length) : id;
}

/** Converts a provider JSON number or numeric string to a plain decimal string. Non-finite values become null. */
export function plainDecimal(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string" && typeof value !== "number") return null;
  const s = typeof value === "string" ? value.trim() : value;
  if (s === "") return null;
  try {
    const d = new D(s);
    return d.isFinite() ? d.toFixed() : null;
  } catch {
    return null;
  }
}

export interface TokenFacts {
  mint: string;
  symbol: string;
  name: string;
  decimals: number;
  imageUrl: string | null;
  coingeckoCoinId: string | null;
  priceUsd: string | null;
  marketCapUsd: string | null;
  fdvUsd: string | null;
  totalReserveUsd: string | null;
  volume24hUsd: string | null;
}

export function mapToken(mint: string, body: CoinGeckoTokenResponse): TokenFacts {
  const a = body.data.attributes;
  return {
    mint,
    symbol: a.symbol,
    name: a.name,
    decimals: a.decimals ?? NaN,
    imageUrl: a.image_url ?? null,
    coingeckoCoinId: a.coingecko_coin_id ?? null,
    priceUsd: plainDecimal(a.price_usd),
    marketCapUsd: plainDecimal(a.market_cap_usd),
    fdvUsd: plainDecimal(a.fdv_usd),
    totalReserveUsd: plainDecimal(a.total_reserve_in_usd),
    volume24hUsd: plainDecimal(a.volume_usd?.h24),
  };
}

export function mapPools(resources: CoinGeckoPoolResource[], fetchedAt: string, endpoint: string): PoolInput[] {
  const source: SourceRef = { provider: "coingecko", endpoint, observedAt: null, fetchedAt, timingNote: "CoinGecko gave no observation time for this pool list; fetch time used." };
  return resources.map((r) => {
    const a = r.attributes;
    const tx = a.transactions?.h24;
    const txCount = tx && typeof tx.buys === "number" && typeof tx.sells === "number" ? tx.buys + tx.sells : null;
    return {
      address: a.address,
      dexId: stripNetwork(r.relationships?.dex?.data.id) ?? a.dex_id ?? null,
      name: a.name ?? a.pool_name ?? null,
      baseMint: stripNetwork(r.relationships?.base_token?.data.id),
      quoteMint: stripNetwork(r.relationships?.quote_token?.data.id),
      reserveUsd: plainDecimal(a.reserve_in_usd),
      volume24hUsd: plainDecimal(a.volume_usd?.h24),
      transactions24h: txCount,
      baseTokenPriceUsd: plainDecimal(a.base_token_price_usd),
      quoteTokenPriceUsd: plainDecimal(a.quote_token_price_usd),
      poolCreatedAt: a.pool_created_at ?? null,
      source,
    };
  });
}

/** Provider OHLCV rows are [unixSeconds, open, high, low, close, volume]. Malformed rows are dropped and counted. */
export function mapCandles(rows: number[][]): { candles: CandleInput[]; dropped: number } {
  const candles: CandleInput[] = [];
  let dropped = 0;
  for (const row of rows) {
    const [t, o, h, l, c, v] = row;
    const values = [o, h, l, c, v];
    if (t === undefined || !Number.isInteger(t) || values.some((x) => x === undefined || !Number.isFinite(x))) {
      dropped += 1;
      continue;
    }
    candles.push({
      time: t,
      open: plainDecimal(o) as string,
      high: plainDecimal(h) as string,
      low: plainDecimal(l) as string,
      close: plainDecimal(c) as string,
      volume: plainDecimal(v) as string,
    });
  }
  return { candles, dropped };
}

/**
 * Standard assessment quantity: the token amount whose market value at the reference price is
 * the methodology's standard notional, rounded down to the allowed decimals. Returns null when
 * the price is not usable.
 */
export function standardQuantity(priceUsd: string | null, decimals: number): string | null {
  if (!priceUsd) return null;
  const price = new D(priceUsd);
  if (!price.isFinite() || !price.gt(0)) return null;
  const dp = Math.min(decimals, METHODOLOGY.limits.maxQuantityTokensDp);
  const q = floorToDecimals(new D(METHODOLOGY.standardNotionalUsd).div(price), dp);
  if (!q.gt(0)) return null;
  return q.toFixed(dp);
}

export function quoteFromJupiter(
  quote: JupiterQuote,
  inputMint: string,
  outputMint: string,
  inputRawAmount: string,
  outputDecimals: number,
): QuoteInput {
  return {
    status: "ok",
    reasonCode: null,
    reasonMessage: null,
    inputMint,
    outputMint,
    inputRawAmount,
    outputRawAmount: quote.outAmountRaw,
    outputDecimals,
    priceImpactPct: quote.priceImpactPct,
    routeLabels: quote.routeLabels,
    requestId: quote.requestId,
    source: { provider: "jupiter", endpoint: "swap/v2/order (quote-only, no taker)", observedAt: null, fetchedAt: quote.fetchedAt, timingNote: "Jupiter gave no observation time; fetch time used." },
  };
}

export function unavailableQuote(
  inputMint: string,
  outputMint: string,
  inputRawAmount: string | null,
  reasonCode: string,
  reasonMessage: string,
  fetchedAt: string,
): QuoteInput {
  return {
    status: "unavailable",
    reasonCode,
    reasonMessage,
    inputMint,
    outputMint,
    inputRawAmount,
    outputRawAmount: null,
    outputDecimals: null,
    priceImpactPct: null,
    routeLabels: [],
    requestId: null,
    source: { provider: "jupiter", endpoint: "swap/v2/order (quote-only, no taker)", observedAt: null, fetchedAt },
  };
}

export interface BuildRiskInputArgs {
  assessedAt: string;
  token: TokenFacts;
  quantity: string;
  referenceFetchedAt: string;
  referenceEndpoint: string;
  pools: PoolInput[];
  outputPriceUsd: string | null;
  outputFetchedAt: string;
  outputEndpoint: string;
  quote: QuoteInput | null;
  volatility: { poolAddress: string; candles: CandleInput[]; fetchedAt: string; endpoint: string } | null;
  dataNotes: string[];
  scenarios?: ScenarioInput[];
}

export function buildRiskInput(a: BuildRiskInputArgs): RiskInput {
  return {
    methodologyVersion: METHODOLOGY.version,
    assessedAt: a.assessedAt,
    asset: { network: "solana", mint: a.token.mint, symbol: a.token.symbol, name: a.token.name, decimals: a.token.decimals },
    quantity: a.quantity,
    reference: {
      priceUsd: a.token.priceUsd,
      source: { provider: "coingecko", endpoint: a.referenceEndpoint, observedAt: null, fetchedAt: a.referenceFetchedAt, timingNote: "CoinGecko token price has no observation time; fetch time used." },
    },
    pools: a.pools,
    outputPrice: {
      mint: SOLANA_MINTS.USDC,
      symbol: "USDC",
      priceUsd: a.outputPriceUsd,
      source: { provider: "coingecko", endpoint: a.outputEndpoint, observedAt: null, fetchedAt: a.outputFetchedAt, timingNote: "CoinGecko simple price has no observation time; fetch time used." },
    },
    quote: a.quote,
    volatility: a.volatility
      ? {
          interval: "day",
          poolAddress: a.volatility.poolAddress,
          candles: a.volatility.candles,
          source: { provider: "coingecko", endpoint: a.volatility.endpoint, observedAt: null, fetchedAt: a.volatility.fetchedAt },
        }
      : null,
    trades: null,
    debtUsd: null,
    scenarios: a.scenarios ?? defaultScenarios(),
    dataNotes: a.dataNotes,
  };
}

export function outputUsdcRawToUsd(raw: string | null, priceUsd: string | null): string | null {
  if (!raw || !priceUsd) return null;
  return rawToHuman(raw, OUTPUT_ASSETS[0].decimals).mul(new D(priceUsd)).toFixed();
}

export function rawAmountFor(quantity: string, decimals: number): string {
  return humanToRawFloor(new D(quantity), decimals);
}

export type { Dec };
