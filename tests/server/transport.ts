import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Test-only transport that replays recorded fixtures by parsed URL path (query strings ignored).
 * The Jupiter route is rescaled to the requested amount, because a recorded quote for 1 SOL cannot
 * answer a request for another size. This transport exists only in tests. Nothing it returns
 * is stored as live data outside the test database.
 */
const fx = (p: string) => readFileSync(join(process.cwd(), "tests/fixtures", p), "utf8");

export const noSleep = async () => {};

export function fixtureTransport(): typeof fetch {
  return (async (input: string | URL | Request) => {
    const u = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const p = u.pathname;
    const json = (body: string) => new Response(body, { status: 200, headers: { "content-type": "application/json" } });
    if (p.includes("/tokens/") && p.endsWith("/pools")) return json(fx("coingecko/sol-top-pools.json"));
    if (p.includes("/tokens/")) return json(fx("coingecko/sol-token.json"));
    if (p.endsWith("/ohlcv/day")) return json(fx("coingecko/pool-8cMg-ohlcv-day.json"));
    if (p.includes("/simple/networks/solana/token_price/")) return json(fx("coingecko/simple-token-price-sol-usdc.json"));
    if (p.endsWith("/swap/v2/order")) {
      const order = JSON.parse(fx("jupiter/order-sol-to-usdc-1sol.json")) as Record<string, unknown>;
      const amount = u.searchParams.get("amount") ?? "0";
      const base = BigInt(order.inAmount as string);
      const out = (BigInt(order.outAmount as string) * BigInt(amount)) / base;
      order.inAmount = amount;
      order.outAmount = out.toString();
      order.otherAmountThreshold = out.toString();
      order.inputMint = u.searchParams.get("inputMint");
      order.outputMint = u.searchParams.get("outputMint");
      return json(JSON.stringify(order));
    }
    if (u.hostname.includes("kamino")) return json(fx("kamino/reserves-metrics-main-market-partial.json"));
    return new Response("not recorded", { status: 404 });
  }) as unknown as typeof fetch;
}
