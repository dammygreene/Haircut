import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { mapCandles, mapPools, mapToken, plainDecimal, rawAmountFor, standardQuantity, stripNetwork } from "@/server/pipeline/mapping";
import type { CoinGeckoPoolResource, CoinGeckoTokenResponse } from "@/server/providers/coingecko";

const fx = (p: string) => JSON.parse(readFileSync(join(process.cwd(), "tests/fixtures", p), "utf8"));
const SOL = "So11111111111111111111111111111111111111112";

describe("mapping: provider payloads to domain values", () => {
  it("maps the recorded SOL token with decimals and price preserved as strings", () => {
    const t = mapToken(SOL, fx("coingecko/sol-token.json") as CoinGeckoTokenResponse);
    expect(t.symbol).toBe("SOL");
    expect(t.decimals).toBe(9);
    expect(t.priceUsd).toBe("65.0349791671");
    expect(t.coingeckoCoinId).toBe("wrapped-solana");
  });

  it("maps pools with network prefixes stripped and reserve kept as a string", () => {
    const body = fx("coingecko/sol-top-pools.json") as { data: CoinGeckoPoolResource[] };
    const pools = mapPools(body.data, "2026-12-03T12:00:00.000Z", "pools");
    const orca = pools.find((p) => p.address === "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE");
    expect(orca?.baseMint).toBeTruthy();
    expect(orca?.baseMint).not.toMatch(/^solana_/);
    expect(orca?.quoteMint).toBe("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
    expect(orca?.reserveUsd).toMatch(/^\d+(\.\d+)?$/);
    expect(orca?.source.observedAt).toBeNull();
  });

  it("never turns a missing reserve into zero", () => {
    expect(plainDecimal(null)).toBeNull();
    expect(plainDecimal("")).toBeNull();
    expect(plainDecimal("NaN")).toBeNull();
    expect(plainDecimal(0)).toBe("0");
  });

  it("writes provider numbers in plain decimal notation, even for tiny values", () => {
    expect(plainDecimal(1e-7)).toBe("0.0000001");
    expect(plainDecimal("1.50")).toBe("1.5");
  });

  it("drops malformed OHLCV rows and counts them", () => {
    const { candles, dropped } = mapCandles([
      [1796256000, 1, 2, 0.5, 1.5, 10],
      [1796169600, null as unknown as number, 2, 0.5, 1.5, 10],
      [1.5, 1, 2, 0.5, 1.5, 10],
    ]);
    expect(candles).toHaveLength(1);
    expect(dropped).toBe(2);
  });

  it("strips the network prefix only when present", () => {
    expect(stripNetwork("solana_abc")).toBe("abc");
    expect(stripNetwork("abc")).toBe("abc");
    expect(stripNetwork(undefined)).toBeNull();
  });
});

describe("standard quantity and raw amounts", () => {
  it("sizes the quantity so market value is at most the standard notional", () => {
    const q = standardQuantity("65.0349791671", 9)!;
    expect(q).toMatch(/^\d+\.\d{1,9}$/);
    // Market value must not exceed 100,000 USD.
    const mv = Number(q) * 65.0349791671;
    expect(mv).toBeLessThanOrEqual(100000);
    expect(mv).toBeGreaterThan(99999.9);
  });

  it("returns null for an unusable price instead of a zero quantity", () => {
    expect(standardQuantity(null, 9)).toBeNull();
    expect(standardQuantity("0", 9)).toBeNull();
    expect(standardQuantity("-1", 9)).toBeNull();
  });

  it("rounds raw amounts down so the quote never exceeds the requested amount", () => {
    expect(rawAmountFor("1.0000000019", 9)).toBe("1000000001");
    expect(rawAmountFor("0.0000000009", 9)).toBe("0");
  });
});
