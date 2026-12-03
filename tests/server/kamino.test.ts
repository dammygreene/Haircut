import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fetchKaminoReserves } from "@/server/collateral/kamino";
import { classifyCollateral } from "@/domain/collateral";
import { CURATED_ASSETS, COLLATERAL_MARKETS } from "@/server/collateral/registry";

const fixture = JSON.parse(readFileSync(join(process.cwd(), "tests/fixtures/kamino/reserves-metrics-main-market-partial.json"), "utf8"));
const market = COLLATERAL_MARKETS[0]!;
const noSleep = async () => {};
const fake = (body: unknown, status = 200) =>
  (async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })) as unknown as typeof fetch;

describe("Kamino collateral source, recorded fixture", () => {
  it("classifies each curated mint from the recorded reserves", async () => {
    const src = await fetchKaminoReserves({ protocol: market.protocol, marketId: market.marketId, fetchImpl: fake(fixture), sleep: noSleep });
    expect(src.ok).toBe(true);
    const byMint = Object.fromEntries(
      CURATED_ASSETS.map((a) => [a.fallbackSymbol, classifyCollateral(a.mint, src, null).status]),
    );
    expect(byMint).toEqual({
      SOL: "VERIFIED_ACCEPTED",
      PYUSD: "VERIFIED_ACCEPTED",
      cbBTC: "VERIFIED_ACCEPTED",
      ETH: "VERIFIED_ACCEPTED",
      JUP: "DELISTED_OR_DISABLED",
      USDC: "VERIFIED_ACCEPTED",
    });
  });

  it("returns a failed source (never an empty success) when Kamino is down", async () => {
    const src = await fetchKaminoReserves({ protocol: market.protocol, marketId: market.marketId, fetchImpl: fake({ error: "x" }, 503), sleep: noSleep });
    expect(src.ok).toBe(false);
    const c = classifyCollateral("So11111111111111111111111111111111111111112", src, null);
    expect(c.status).toBe("NOT_VERIFIED");
    expect(c.reasonCode).toBe("SOURCE_FAILED");
  });

  it("rejects a non-list body as a failed source", async () => {
    const src = await fetchKaminoReserves({ protocol: market.protocol, marketId: market.marketId, fetchImpl: fake({ not: "a list" }), sleep: noSleep });
    expect(src.ok).toBe(false);
  });

  it("does not let one malformed entry hide the others", async () => {
    const body = [...fixture, { junk: true }];
    const src = await fetchKaminoReserves({ protocol: market.protocol, marketId: market.marketId, fetchImpl: fake(body), sleep: noSleep });
    expect(src.ok).toBe(true);
    expect(classifyCollateral("So11111111111111111111111111111111111111112", src, null).status).toBe("VERIFIED_ACCEPTED");
  });
});
