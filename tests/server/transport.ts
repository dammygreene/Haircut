import { readFileSync } from "node:fs";
import { join } from "node:path";
import { recordedFetch } from "@/server/pipeline/sources";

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

/**
 * Test-only synthetic inputs. They make an otherwise-recorded SOL run complete so the
 * attestation path can be exercised offline. They are never stored as live or recorded data:
 * the test uses a separate database and checks the labels.
 */
export function syntheticCompleteFetch(): typeof fetch {
  const base = recordedFetch();
  const orca = "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE";
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.includes("/tokens/So11111111111111111111111111111111111111112/pools")) {
      const body = JSON.parse(fx("coingecko/sol-top-pools.json")) as { data: Array<{ id: string; attributes: Record<string, unknown>; relationships: unknown }> };
      const clone = JSON.parse(JSON.stringify(body.data.find((p) => p.attributes.address === orca)));
      clone.attributes.address = "SyntheticTestPool1111111111111111111111111111";
      clone.attributes.name = "SYNTHETIC / SOL (test only)";
      clone.attributes.reserve_in_usd = "5000000";
      clone.attributes.base_token_price_usd = "64.9";
      body.data.push(clone);
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (url.includes(`/pools/${orca}/ohlcv/day`) || url.includes("/ohlcv/day")) {
      // 30 synthetic daily candles, deterministic. Test data only.
      const rows = Array.from({ length: 30 }, (_, i) => {
        const close = 60 + ((i * 7) % 11) * 0.5;
        return [1796256000 - i * 86400, close, close + 1, close - 1, close + 0.25, 1000000 + i];
      });
      return new Response(JSON.stringify({ data: { attributes: { ohlcv_list: rows } } }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (url.includes("/swap/v2/order")) {
      // Synthetic quote for the requested amount, at 64.5 USDC per SOL. Test data only.
      const requested = new URL(url).searchParams.get("amount") ?? "0";
      const out = (BigInt(requested) * 645n) / 10000n;
      const body = { ...JSON.parse(fx("jupiter/order-sol-to-usdc-1sol.json")), inAmount: requested, outAmount: out.toString(), priceImpactPct: "0.0002" };
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    }
    return base(input, init);
  }) as unknown as typeof fetch;
}


/**
 * Recorded transport with the Kamino response replaced by `mutate` (or a failure when mutate
 * returns a Response). Used only to drive each collateral state through the pipeline. Test only.
 */
export function kaminoOverrideFetch(
  mutate: (reserves: Array<Record<string, unknown>>) => Array<Record<string, unknown>> | Response,
): typeof fetch {
  const base = fixtureTransport();
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const u = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (!u.hostname.includes("kamino")) return base(input, init);
    const reserves = JSON.parse(fx("kamino/reserves-metrics-main-market-partial.json")) as Array<Record<string, unknown>>;
    const out = mutate(reserves);
    if (out instanceof Response) return out;
    return new Response(JSON.stringify(out), { status: 200, headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
}
