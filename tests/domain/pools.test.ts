import { describe, expect, it } from "vitest";
import { evaluatePools, weightedMedian } from "@/domain/pools";
import { SOLANA_MINTS } from "@/domain/methodology";
import { D } from "@/domain/numeric";
import type { PoolInput, SourceRef } from "@/domain/types";

const NOW = "2026-12-03T12:00:00.000Z";
const SOL = SOLANA_MINTS.SOL;
const src: SourceRef = { provider: "coingecko", endpoint: "pools", observedAt: null, fetchedAt: NOW };

/** Mirrors the recorded SOL/USDC Orca pool (tests/fixtures/coingecko/sol-top-pools.json). */
const ORCA_SOL_USDC: PoolInput = {
  address: "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE",
  dexId: "orca",
  name: "SOL / USDC",
  baseMint: SOL,
  quoteMint: SOLANA_MINTS.USDC,
  reserveUsd: "17003847.7308",
  volume24hUsd: "111852813.342923",
  transactions24h: 117_000,
  baseTokenPriceUsd: "64.3947747745",
  quoteTokenPriceUsd: "0.99863818466387755",
  poolCreatedAt: "2026-05-01T00:00:06Z",
  source: src,
};

/** Mirrors the recorded MONERO / SOL pool: SOL is the quote, the counterpart is not a reference asset, and it is 1 day old. */
const MONERO_SOL_NEW: PoolInput = {
  address: "8cMgHPCdGTUxRgxtbBWss47dVK7Qeqi6F6Y4sPmDkatZ",
  dexId: "raydium-clmm",
  name: "MONERO / SOL",
  baseMint: "CFR5dtNqxW2SXqKMT4nc3sGSkWMntSgoYHDzZwoxEQ4r",
  quoteMint: SOL,
  reserveUsd: "2038933259.394",
  volume24hUsd: "2067611.11",
  transactions24h: 251,
  baseTokenPriceUsd: "332.3012757295",
  quoteTokenPriceUsd: "65.034979167146312959605029668",
  poolCreatedAt: "2026-12-02T17:28:04Z",
  source: src,
};

const SOL_USDT_OLD: PoolInput = {
  ...ORCA_SOL_USDC,
  address: "SolUsdtPool1111111111111111111111111111111111",
  name: "SOL / USDT",
  quoteMint: SOLANA_MINTS.USDT,
  reserveUsd: "2000000",
  baseTokenPriceUsd: "64.5",
  poolCreatedAt: "2026-04-01T00:00:00Z",
};

describe("evaluatePools: inclusion policy", () => {
  it("includes an established SOL/USDC pool and uses its base price for SOL", () => {
    const e = evaluatePools(SOL, [ORCA_SOL_USDC], NOW);
    expect(e.decisions[0]?.included).toBe(true);
    expect(e.decisions[0]?.tokenPriceUsd).toBe("64.3947747745");
    expect(e.depthProxyUsd?.toFixed()).toBe("17003847.7308");
  });

  it("excludes a young pool whose counterpart is not a reference asset, with both reasons", () => {
    const e = evaluatePools(SOL, [MONERO_SOL_NEW], NOW);
    const d = e.decisions[0];
    expect(d?.included).toBe(false);
    expect(d?.exclusionCodes).toEqual(expect.arrayContaining(["COUNTERPART_NOT_REFERENCE", "POOL_TOO_NEW"]));
    expect(d?.exclusionReasons.length).toBeGreaterThanOrEqual(2);
    expect(e.depthProxyUsd).toBeNull();
  });

  it("uses the quote-side price when the asset is the quote token of a pool", () => {
    const usdcMint = SOLANA_MINTS.USDC;
    const pool: PoolInput = {
      ...ORCA_SOL_USDC,
      baseMint: SOL,
      quoteMint: usdcMint,
      baseTokenPriceUsd: "64",
      quoteTokenPriceUsd: "0.998",
    };
    const e = evaluatePools(usdcMint, [pool], NOW);
    expect(e.decisions[0]?.tokenPriceUsd).toBe("0.998");
  });

  it("excludes pools that do not contain the mint at all", () => {
    const e = evaluatePools(SOLANA_MINTS.USDT, [ORCA_SOL_USDC], NOW);
    expect(e.decisions[0]?.exclusionCodes).toContain("MINT_NOT_IN_PAIR");
  });

  it("treats a missing or zero reserve as missing, not as zero", () => {
    const e = evaluatePools(SOL, [{ ...ORCA_SOL_USDC, reserveUsd: null }, { ...SOL_USDT_OLD, reserveUsd: "0" }], NOW);
    expect(e.decisions.every((d) => !d.included)).toBe(true);
    expect(e.decisions.every((d) => d.exclusionCodes.includes("RESERVE_MISSING"))).toBe(true);
  });

  it("excludes pools with unknown creation time", () => {
    const e = evaluatePools(SOL, [{ ...ORCA_SOL_USDC, poolCreatedAt: null }], NOW);
    expect(e.decisions[0]?.exclusionCodes).toContain("POOL_AGE_UNKNOWN");
  });

  it("flags a price outlier against the reserve-weighted median of other pools", () => {
    const outlier: PoolInput = { ...SOL_USDT_OLD, address: "OutlierPool", baseTokenPriceUsd: "90", reserveUsd: "100000" };
    const e = evaluatePools(SOL, [ORCA_SOL_USDC, SOL_USDT_OLD, outlier], NOW);
    const d = e.decisions.find((x) => x.address === "OutlierPool");
    expect(d?.exclusionCodes).toContain("PRICE_OUTLIER");
    expect(e.included.map((x) => x.address)).toEqual(expect.arrayContaining([ORCA_SOL_USDC.address, SOL_USDT_OLD.address]));
  });

  it("reports the depth pool share of total included reserve", () => {
    const e = evaluatePools(SOL, [ORCA_SOL_USDC, SOL_USDT_OLD], NOW);
    expect(e.depthPool?.address).toBe(ORCA_SOL_USDC.address);
    expect(e.depthPoolSharePct?.toDecimalPlaces(4).toFixed()).toBe("89.4758");
  });

  it("is deterministic regardless of pool order", () => {
    const a = evaluatePools(SOL, [ORCA_SOL_USDC, SOL_USDT_OLD, MONERO_SOL_NEW], NOW);
    const b = evaluatePools(SOL, [MONERO_SOL_NEW, SOL_USDT_OLD, ORCA_SOL_USDC], NOW);
    expect(a.depthProxyUsd?.toFixed()).toBe(b.depthProxyUsd?.toFixed());
    expect(a.weightedMedianPriceUsd?.toFixed()).toBe(b.weightedMedianPriceUsd?.toFixed());
    expect(a.included.map((x) => x.address).sort()).toEqual(b.included.map((x) => x.address).sort());
  });
});

describe("weightedMedian", () => {
  it("returns the price where cumulative weight crosses half", () => {
    const m = weightedMedian([
      { price: D(10), weight: D(1) },
      { price: D(20), weight: D(5) },
      { price: D(30), weight: D(1) },
    ]);
    expect(m?.toFixed()).toBe("20");
  });

  it("is robust to a single extreme low-weight price", () => {
    // Sorted: 100 (w10), 101 (w10), 1,000,000 (w1). Half of total weight 21 is 10.5, reached at 101.
    const m = weightedMedian([
      { price: D(1_000_000), weight: D(1) },
      { price: D(100), weight: D(10) },
      { price: D(101), weight: D(10) },
    ]);
    expect(m?.toFixed()).toBe("101");
  });

  it("returns null for no points", () => {
    expect(weightedMedian([])).toBeNull();
  });
});
