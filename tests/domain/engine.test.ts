import { describe, expect, it } from "vitest";
import { RiskInputError, impactFraction, runRiskEngine } from "@/domain/engine";
import { METHODOLOGY_VERSION, SOLANA_MINTS, defaultScenarios } from "@/domain/methodology";
import { D } from "@/domain/numeric";
import type { PoolInput, QuoteInput, RiskInput, SourceRef } from "@/domain/types";

const ASSESSED_AT = "2026-12-03T12:00:00.000Z";
const SOL = SOL_MINT();

function SOL_MINT() {
  return SOLANA_MINTS.SOL;
}

function src(fetchedAt = ASSESSED_AT, observedAt: string | null = null): SourceRef {
  return { provider: "coingecko", endpoint: "test", observedAt, fetchedAt, timingNote: undefined };
}

const SOL_USDC_POOL: PoolInput = {
  address: "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE",
  dexId: "orca",
  name: "SOL / USDC",
  baseMint: SOL,
  quoteMint: SOLANA_MINTS.USDC,
  reserveUsd: "17000000",
  volume24hUsd: "111852813.34",
  transactions24h: 117_000,
  baseTokenPriceUsd: "64.3947747745",
  quoteTokenPriceUsd: "0.9986",
  poolCreatedAt: "2026-05-01T00:00:06Z",
  source: src(),
};

const SOL_USDT_POOL: PoolInput = {
  address: "USDTPool1111111111111111111111111111111111111",
  dexId: "raydium",
  name: "SOL / USDT",
  baseMint: SOL,
  quoteMint: SOLANA_MINTS.USDT,
  reserveUsd: "2000000",
  volume24hUsd: "1000000",
  transactions24h: 4000,
  baseTokenPriceUsd: "65.1",
  quoteTokenPriceUsd: "1.0",
  poolCreatedAt: "2026-04-01T00:00:00Z",
  source: src(),
};

const YOUNG_POOL: PoolInput = {
  ...SOL_USDT_POOL,
  address: "YoungPool11111111111111111111111111111111111",
  reserveUsd: "900000000",
  poolCreatedAt: "2026-12-02T18:00:00Z",
};

/** Quote for 1500 SOL returning 96,000.00 USDC. */
const OK_QUOTE: QuoteInput = {
  status: "ok",
  reasonCode: null,
  reasonMessage: null,
  inputMint: SOL,
  outputMint: SOLANA_MINTS.USDC,
  inputRawAmount: "1500000000000",
  outputRawAmount: "96000000000",
  outputDecimals: 6,
  priceImpactPct: "0.12",
  routeLabels: ["Orca"],
  requestId: "req-1",
  source: src(),
};

function baseInput(overrides: Partial<RiskInput> = {}): RiskInput {
  return {
    methodologyVersion: METHODOLOGY_VERSION,
    assessedAt: ASSESSED_AT,
    asset: { network: "solana", mint: SOL, symbol: "SOL", name: "Wrapped SOL", decimals: 9 },
    quantity: "1500",
    reference: { priceUsd: "65", source: src() },
    pools: [SOL_USDC_POOL, SOL_USDT_POOL],
    outputPrice: { mint: SOLANA_MINTS.USDC, symbol: "USDC", priceUsd: "1", source: src() },
    quote: OK_QUOTE,
    volatility: null,
    trades: null,
    debtUsd: null,
    scenarios: defaultScenarios(),
    dataNotes: [],
    ...overrides,
  };
}

describe("runRiskEngine: market value and quote", () => {
  it("computes market value as quantity times reference price", () => {
    const r = runRiskEngine(baseInput());
    expect(r.marketValueUsd).toBe("97500.000000");
    expect(r.referencePriceUsd).toBe("65");
    expect(r.quantity).toBe("1500.000000000");
  });

  it("computes the quote recovery and quote haircut from the route output", () => {
    const r = runRiskEngine(baseInput());
    expect(r.quote.status).toBe("ok");
    expect(r.quote.outputAmount).toBe("96000.000000");
    expect(r.quote.recoveryUsd).toBe("96000.000000");
    // 1 - 96000 / 97500 = 0.0153846... -> 1.5385 %
    expect(r.quote.haircutPct).toBe("1.5385");
    expect(r.quote.label).toBe("QUOTE-BASED");
  });

  it("values the quote output with the output token price, not a fixed $1 peg", () => {
    const r = runRiskEngine(
      baseInput({ outputPrice: { mint: SOLANA_MINTS.USDC, symbol: "USDC", priceUsd: "0.98", source: src() } }),
    );
    expect(r.quote.recoveryUsd).toBe("94080.000000");
    expect(r.quote.haircutPct).toBe("3.5077");
  });

  it("reports the quote as unavailable, never as zero, when the route is missing", () => {
    const r = runRiskEngine(
      baseInput({
        quote: {
          ...OK_QUOTE,
          status: "unavailable",
          reasonCode: "NO_ROUTE",
          reasonMessage: "No route found for this size.",
          outputRawAmount: null,
          outputDecimals: null,
        },
      }),
    );
    expect(r.quote.status).toBe("unavailable");
    expect(r.quote.reasonCode).toBe("NO_ROUTE");
    expect(r.quote.recoveryUsd).toBeNull();
    expect(r.quote.haircutPct).toBeNull();
    expect(r.flags).toContain("QUOTE_UNAVAILABLE");
    expect(r.completeness.level).toBe("MEDIUM");
  });

  it("treats an empty route output as unavailable rather than zero recovery", () => {
    const r = runRiskEngine(baseInput({ quote: { ...OK_QUOTE, outputRawAmount: "0" } }));
    expect(r.quote.status).toBe("unavailable");
    expect(r.quote.reasonCode).toBe("EMPTY_ROUTE");
  });

  it("does not convert the quote when the output price is unavailable", () => {
    const r = runRiskEngine(
      baseInput({ outputPrice: { mint: SOLANA_MINTS.USDC, symbol: "USDC", priceUsd: null, source: src() } }),
    );
    expect(r.quote.status).toBe("unavailable");
    expect(r.quote.reasonCode).toBe("OUTPUT_PRICE_UNAVAILABLE");
  });
});

describe("runRiskEngine: scenarios", () => {
  it("standard scenario equals the quote and is labelled QUOTE-BASED", () => {
    const r = runRiskEngine(baseInput());
    const standard = r.scenarios.find((s) => s.key === "standard");
    expect(standard?.status).toBe("computed");
    expect(standard?.recoveryUsd).toBe("96000.000000");
    expect(standard?.haircutPct).toBe("1.5385");
    expect(standard?.label).toBe("QUOTE-BASED");
    expect(standard?.baseSource).toBe("QUOTE");
    expect(standard?.additionalImpactPct).toBe("0.0000");
  });

  it("stressed scenarios are labelled SIMULATED and reduce recovery monotonically", () => {
    const r = runRiskEngine(baseInput());
    const moderate = r.scenarios.find((s) => s.key === "moderate");
    const severe = r.scenarios.find((s) => s.key === "severe");
    expect(moderate?.label).toBe("SIMULATED");
    expect(severe?.label).toBe("SIMULATED");
    expect(D(moderate?.recoveryUsd as string).lt(96000)).toBe(true);
    expect(D(severe?.recoveryUsd as string).lt(D(moderate?.recoveryUsd as string))).toBe(true);
  });

  it("composes price shock and liquidity impact as the methodology documents", () => {
    // Moderate: s = 10%, l = 25%, depth proxy 17,000,000 (the largest included pool), MV = 97,500,
    // base recovery = the 96,000 quote.
    //   impact(MV, D)       = 0.5 * 97,500 / 17,000,000
    //   impact(MV, D * 0.75)= 0.5 * 97,500 / 12,750,000
    //   additional          = 1 - (1 - impact_stressed) / (1 - impact_base)
    //   recovery            = 96,000 * (1 - 0.10) * (1 - additional)
    // Computed here at full precision, independent of the rounding applied to the output.
    const r = runRiskEngine(baseInput());
    const moderate = r.scenarios.find((s) => s.key === "moderate");
    const impBase = D("0.5").mul(97500).div(17_000_000);
    const impStressed = D("0.5").mul(97500).div(D(17_000_000).mul("0.75"));
    const additional = D(1).minus(D(1).minus(impStressed).div(D(1).minus(impBase)));
    const expectedRecovery = D(96000).mul(D("0.9")).mul(D(1).minus(additional));
    expect(D(moderate?.recoveryUsd as string).minus(expectedRecovery).abs().lt("0.000001")).toBe(true);
    expect(D(moderate?.additionalImpactPct as string).minus(additional.mul(100)).abs().lt("0.0001")).toBe(true);
  });

  it("a 100% price shock drives recovery to zero and haircut to 100%", () => {
    const r = runRiskEngine(
      baseInput({ scenarios: [{ key: "custom", label: "Wipe-out", priceShockPct: "100", liquidityReductionPct: "0" }] }),
    );
    const s = r.scenarios[0];
    expect(s?.recoveryUsd).toBe("0.000000");
    expect(s?.haircutPct).toBe("100.0000");
  });

  it("a 100% liquidity reduction is bounded by the maximum impact", () => {
    const r = runRiskEngine(
      baseInput({ scenarios: [{ key: "custom", label: "No depth", priceShockPct: "0", liquidityReductionPct: "100" }] }),
    );
    const s = r.scenarios[0];
    expect(s?.status).toBe("computed");
    expect(D(s?.additionalImpactPct as string).lte(95)).toBe(true);
    expect(D(s?.recoveryUsd as string).gt(0)).toBe(true);
  });

  it("custom scenario with zero shocks uses the quote and keeps the QUOTE-BASED label", () => {
    const r = runRiskEngine(
      baseInput({ scenarios: [{ key: "custom", label: "Custom", priceShockPct: "0", liquidityReductionPct: "0" }] }),
    );
    expect(r.scenarios[0]?.label).toBe("QUOTE-BASED");
  });

  it("debt shortfall is floored at zero and only present when debt is provided", () => {
    const without = runRiskEngine(baseInput());
    expect(without.scenarios.every((s) => s.debtShortfallUsd === null)).toBe(true);

    const withDebt = runRiskEngine(baseInput({ debtUsd: "90000" }));
    const standard = withDebt.scenarios.find((s) => s.key === "standard");
    const severe = withDebt.scenarios.find((s) => s.key === "severe");
    expect(standard?.debtShortfallUsd).toBe("0.000000");
    expect(severe?.debtShortfallUsd).toBe(
      D(90000).minus(D(severe?.recoveryUsd as string)).toFixed(6),
    );
  });

  it("uses the model base when no quote exists, and labels the result SIMULATED", () => {
    const r = runRiskEngine(
      baseInput({
        quote: { ...OK_QUOTE, status: "unavailable", reasonCode: "PROVIDER_ERROR", reasonMessage: "Upstream 503.", outputRawAmount: null, outputDecimals: null },
      }),
    );
    const standard = r.scenarios.find((s) => s.key === "standard");
    expect(standard?.status).toBe("computed");
    expect(standard?.baseSource).toBe("MODEL_NO_QUOTE");
    expect(standard?.label).toBe("SIMULATED");
    // Base = MV * (1 - impact(MV, D)); impact at depth 17,000,000 = 0.5 * 97500/17000000 = 0.00286765.
    expect(D(standard?.recoveryUsd as string).minus(D(97500).mul(D(1).minus("0.00286765"))).abs().lt("0.01")).toBe(true);
  });

  it("withholds recovery figures when completeness is LOW, but keeps market value", () => {
    const stale = runRiskEngine(
      baseInput({ reference: { priceUsd: "65", source: src(ASSESSED_AT, "2026-12-03T11:50:00.000Z") } }),
    );
    expect(stale.completeness.level).toBe("LOW");
    expect(stale.flags).toContain("PRICE_STALE");
    expect(stale.marketValueUsd).toBe("97500.000000");
    expect(stale.scenarios.every((s) => s.status === "withheld")).toBe(true);
    expect(stale.scenarios.every((s) => s.recoveryUsd === null)).toBe(true);
  });

  it("withholds recovery when the reference price diverges from pool prices", () => {
    const r = runRiskEngine(baseInput({ reference: { priceUsd: "80", source: src() } }));
    expect(r.priceCheck.status).toBe("divergent");
    expect(r.flags).toContain("PRICE_DIVERGENCE");
    expect(r.completeness.level).toBe("LOW");
    expect(r.scenarios.every((s) => s.status === "withheld")).toBe(true);
  });

  it("reports unavailable scenarios when the reference price is missing", () => {
    const r = runRiskEngine(baseInput({ reference: { priceUsd: null, source: src() } }));
    expect(r.marketValueUsd).toBeNull();
    expect(r.flags).toContain("REFERENCE_PRICE_UNAVAILABLE");
    expect(r.completeness.level).toBe("LOW");
    expect(r.scenarios.every((s) => s.status === "unavailable" && s.recoveryUsd === null)).toBe(true);
  });

  it("explains that a liquidity reduction cannot be modelled without a depth proxy", () => {
    const r = runRiskEngine(baseInput({ pools: [], quote: { ...OK_QUOTE } }));
    const moderate = r.scenarios.find((s) => s.key === "moderate");
    expect(moderate?.status).toBe("unavailable");
    expect(moderate?.reason).toContain("depth proxy");
    // A price-only standard scenario still works from the quote.
    expect(r.scenarios.find((s) => s.key === "standard")?.status).toBe("computed");
    expect(r.flags).toContain("DEPTH_PROXY_UNAVAILABLE");
  });
});

describe("runRiskEngine: completeness and quality", () => {
  it("is HIGH when price, pools, quote and candles are all present", () => {
    const candles = Array.from({ length: 12 }, (_, i) => ({
      time: 1_796_000_000 + i * 86_400,
      open: "1",
      high: "1",
      low: "1",
      close: String(60 + (i % 3)),
      volume: "1",
    }));
    const r = runRiskEngine(
      baseInput({
        pools: [SOL_USDC_POOL, SOL_USDT_POOL],
        volatility: { interval: "day", poolAddress: SOL_USDC_POOL.address, candles, source: src() },
      }),
    );
    expect(r.completeness.level).toBe("HIGH");
    expect(r.volatility?.candleCount).toBe(12);
    expect(r.volatility?.realisedVolatilityPct).not.toBeNull();
    expect(r.priceCheck.status).toBe("consistent");
  });

  it("is MEDIUM when there is a single pool and no candles", () => {
    const r = runRiskEngine(baseInput({ pools: [SOL_USDC_POOL] }));
    expect(r.completeness.level).toBe("MEDIUM");
    expect(r.completeness.reasons.join(" ")).toContain("at least 2");
  });

  it("uses the largest included pool as the depth proxy and excludes young or foreign pools", () => {
    const r = runRiskEngine(baseInput({ pools: [SOL_USDC_POOL, SOL_USDT_POOL, YOUNG_POOL] }));
    expect(r.depth.proxyUsd).toBe("17000000.000000");
    expect(r.depth.poolAddress).toBe(SOL_USDC_POOL.address);
    expect(r.depth.includedPoolCount).toBe(2);
    expect(r.depth.excludedPoolCount).toBe(1);
    const young = r.pools.find((p) => p.address === YOUNG_POOL.address);
    expect(young?.included).toBe(false);
    expect(young?.exclusionCodes).toContain("POOL_TOO_NEW");
  });

  it("records the depth share of the included pool reserves", () => {
    const r = runRiskEngine(baseInput());
    // 17,000,000 / 19,000,000 = 89.4737 %
    expect(r.depth.sharePct).toBe("89.4737");
  });
});

describe("runRiskEngine: validation", () => {
  it.each([
    ["negative quantity", { quantity: "-1" }],
    ["zero quantity", { quantity: "0" }],
    ["scientific notation", { quantity: "1e3" }],
    ["NaN quantity", { quantity: "NaN" }],
    ["negative debt", { debtUsd: "-5" }],
    ["shock above 100", { scenarios: [{ key: "custom" as const, label: "x", priceShockPct: "150", liquidityReductionPct: "0" }] }],
    ["negative liquidity reduction", { scenarios: [{ key: "custom" as const, label: "x", priceShockPct: "0", liquidityReductionPct: "-1" }] }],
  ])("rejects %s with RiskInputError", (_label, override) => {
    expect(() => runRiskEngine(baseInput(override as Partial<RiskInput>))).toThrow(RiskInputError);
  });

  it("rejects an input prepared for a different methodology version", () => {
    expect(() => runRiskEngine(baseInput({ methodologyVersion: "9.9.9" }))).toThrow(/methodology/);
  });

  it("handles very large quantities without exponent notation", () => {
    const r = runRiskEngine(baseInput({ quantity: "1000000000000" }));
    expect(r.marketValueUsd).toBe("65000000000000.000000");
  });

  it("handles very small quantities with exact decimals", () => {
    const r = runRiskEngine(baseInput({ quantity: "0.000000001", reference: { priceUsd: "65", source: src() } }));
    expect(r.quantity).toBe("0.000000001");
    expect(r.marketValueUsd).toBe("0.000000");
  });
});

describe("runRiskEngine: determinism", () => {
  it("returns byte-identical output for identical input", () => {
    const input = baseInput({ debtUsd: "50000" });
    const a = JSON.stringify(runRiskEngine(input));
    const b = JSON.stringify(runRiskEngine(structuredClone(input)));
    expect(a).toBe(b);
  });
});

describe("impactFraction", () => {
  it("is zero-free, monotonic in size and bounded by maxImpact", () => {
    const depth = D(1_000_000);
    const small = impactFraction(D(1000), depth);
    const big = impactFraction(D(100_000), depth);
    const huge = impactFraction(D(1_000_000_000), depth);
    expect(small.gt(0)).toBe(true);
    expect(big.gt(small)).toBe(true);
    expect(huge.toFixed()).toBe("0.95");
  });

  it("uses the minimum depth floor when depth is tiny", () => {
    // Floor is $10,000. A $1,000 position in a $1 pool behaves like a $10,000 pool.
    expect(impactFraction(D(1000), D(1)).toFixed()).toBe(impactFraction(D(1000), D(10_000)).toFixed());
  });
});
