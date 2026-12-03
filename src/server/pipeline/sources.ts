import "server-only";
import path from "node:path";
import { readFileSync } from "node:fs";
import { getEnv } from "@/server/env";
import { CoinGeckoClient, coinGeckoConfigFromEnv } from "@/server/providers/coingecko";
import { getQuoteOnly, jupiterConfigFromEnv } from "@/server/providers/jupiter";
import { fetchKaminoReserves } from "@/server/collateral/kamino";
import { COLLATERAL_MARKETS } from "@/server/collateral/registry";
import type { PipelineSources } from "@/server/pipeline/refresh";
import { SOLANA_MINTS } from "@/domain/methodology";

/** Live sources: real providers, keys read from the server environment only. */
export function liveSources(): PipelineSources {
  const cg = new CoinGeckoClient(coinGeckoConfigFromEnv());
  const jup = jupiterConfigFromEnv();
  return {
    mode: "live",
    coingecko: cg,
    quote: (args) => getQuoteOnly(jup, args),
    collateral: () =>
      Promise.all(COLLATERAL_MARKETS.map((m) => fetchKaminoReserves({ protocol: m.protocol, marketId: m.marketId }))),
  };
}

/**
 * Recorded sources: responses replayed from tests/fixtures. Anything not recorded returns 404,
 * which the pipeline records as a provider failure. Results are stored with dataMode "recorded"
 * and are never presented as live.
 */
export function recordedFetch(): typeof fetch {
  const root = path.resolve(process.cwd(), "tests/fixtures");
  const json = (rel: string) => readFileSync(path.join(root, rel), "utf8");
  const reply = (body: string, status = 200) =>
    new Response(body, { status, headers: { "content-type": "application/json" } });
  const notRecorded = () => reply(JSON.stringify({ error: "Not present in the recorded fixture set." }), 404);

  return (async (input: string | URL | Request) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const p = url.pathname;
    if (url.hostname === "api.jup.ag" || url.hostname === "lite-api.jup.ag") {
      return reply(json("jupiter/order-sol-to-usdc-1sol.json"));
    }
    if (url.hostname === "api.kamino.finance") {
      return reply(json("kamino/reserves-metrics-main-market-partial.json"));
    }
    const tokenMatch = /\/onchain\/networks\/solana\/tokens\/([^/]+)(\/pools)?$/.exec(p);
    if (tokenMatch) {
      const mint = decodeURIComponent(tokenMatch[1] ?? "");
      if (mint !== SOLANA_MINTS.SOL) return notRecorded();
      return reply(json(tokenMatch[2] ? "coingecko/sol-top-pools.json" : "coingecko/sol-token.json"));
    }
    const ohlcv = /\/onchain\/networks\/solana\/pools\/([^/]+)\/ohlcv\/day$/.exec(p);
    if (ohlcv) {
      if (decodeURIComponent(ohlcv[1] ?? "") !== "8cMgHPCdGTUxRgxtbBWss47dVK7Qeqi6F6Y4sPmDkatZ") return notRecorded();
      return reply(json("coingecko/pool-8cMg-ohlcv-day.json"));
    }
    if (p.startsWith("/api/v3/onchain/simple/networks/solana/token_price/") || p.startsWith("/onchain/simple/networks/solana/token_price/")) {
      return reply(json("coingecko/simple-token-price-sol-usdc.json"));
    }
    return notRecorded();
  }) as unknown as typeof fetch;
}

export function recordedSources(): PipelineSources {
  const fetchImpl = recordedFetch();
  const cg = new CoinGeckoClient({
    baseUrl: "https://recorded.invalid/api/v3",
    apiKey: "recorded",
    fetchImpl,
    sleep: async () => {},
    useCache: false,
  });
  const jup = { baseUrl: "https://recorded.invalid/swap/v2", apiKey: "", fetchImpl, sleep: async () => {} };
  return {
    mode: "recorded",
    coingecko: cg,
    quote: (args) => getQuoteOnly(jup, args),
    collateral: () =>
      Promise.all(
        COLLATERAL_MARKETS.map((m) => fetchKaminoReserves({ protocol: m.protocol, marketId: m.marketId, fetchImpl, sleep: async () => {} })),
      ),
  };
}

export function assertLiveConfigured(): void {
  const env = getEnv();
  if (!env.COINGECKO_API_KEY.trim()) {
    throw new Error("COINGECKO_API_KEY is not set. Live refresh needs a CoinGecko key on the server.");
  }
}
