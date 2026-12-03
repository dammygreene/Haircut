import "server-only";
import { z } from "zod";
import { getEnv } from "@/server/env";
import { ProviderError, requestJson, type RawProviderResponse } from "@/server/providers/http";
import { sharedCache } from "@/server/providers/cache";

/**
 * CoinGecko onchain (DEX) data, server-side only. The API key is only ever read here and is
 * never placed in a client bundle, a URL that is logged, or a returned payload.
 */

const PROVIDER = "CoinGecko";
const SOLANA = "solana";

const numStr = z.string().nullable().optional();

export const tokenSchema = z.object({
  data: z.object({
    id: z.string(),
    attributes: z.object({
      address: z.string(),
      name: z.string(),
      symbol: z.string(),
      decimals: z.number().int().nullable().optional(),
      image_url: z.string().nullable().optional(),
      coingecko_coin_id: z.string().nullable().optional(),
      price_usd: numStr,
      fdv_usd: numStr,
      market_cap_usd: numStr,
      total_reserve_in_usd: numStr,
      volume_usd: z.object({ h24: numStr }).partial().nullable().optional(),
    }),
    relationships: z
      .object({ top_pools: z.object({ data: z.array(z.object({ id: z.string() })) }).optional() })
      .optional(),
  }),
});

const poolAttributes = z.object({
  address: z.string(),
  name: z.string(),
  pool_name: z.string().nullable().optional(),
  dex_id: z.string().nullable().optional(),
  base_token_price_usd: numStr,
  quote_token_price_usd: numStr,
  reserve_in_usd: numStr,
  fdv_usd: numStr,
  market_cap_usd: numStr,
  pool_created_at: z.string().nullable().optional(),
  volume_usd: z.object({ h24: numStr }).partial().nullable().optional(),
  transactions: z
    .object({ h24: z.object({ buys: z.number(), sells: z.number() }).partial().nullable().optional() })
    .partial()
    .nullable()
    .optional(),
});

export const poolResourceSchema = z.object({
  id: z.string(),
  type: z.string().optional(),
  attributes: poolAttributes,
  relationships: z
    .object({
      base_token: z.object({ data: z.object({ id: z.string() }) }).optional(),
      quote_token: z.object({ data: z.object({ id: z.string() }) }).optional(),
      dex: z.object({ data: z.object({ id: z.string() }) }).optional(),
    })
    .optional(),
});

export const poolsListSchema = z.object({ data: z.array(poolResourceSchema) });
export const poolDetailSchema = z.object({ data: poolResourceSchema });

export const ohlcvSchema = z.object({
  data: z.object({
    attributes: z.object({ ohlcv_list: z.array(z.array(z.number())) }),
  }),
  meta: z
    .object({
      base: z.object({ address: z.string().nullable().optional(), symbol: z.string().nullable().optional() }).optional(),
      quote: z.object({ address: z.string().nullable().optional(), symbol: z.string().nullable().optional() }).optional(),
    })
    .optional(),
});

export const simplePriceSchema = z.object({
  data: z.object({
    attributes: z.object({ token_prices: z.record(z.string(), z.string().nullable()) }),
  }),
});

const TTL = {
  token: 60_000,
  pools: 120_000,
  poolDetail: 120_000,
  ohlcv: 15 * 60_000,
  price: 60_000,
} as const;

export interface CoinGeckoConfig {
  baseUrl: string;
  apiKey: string;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  useCache?: boolean;
  capture?: (raw: RawProviderResponse) => void;
}

export function coinGeckoConfigFromEnv(): CoinGeckoConfig {
  const env = getEnv();
  if (!env.COINGECKO_API_KEY.trim()) {
    throw new ProviderError(PROVIDER, "NOT_CONFIGURED", "CoinGecko API key is not configured.");
  }
  return { baseUrl: env.COINGECKO_API_BASE_URL.replace(/\/$/, ""), apiKey: env.COINGECKO_API_KEY };
}

export interface FetchedAt {
  fetchedAt: string;
}

export class CoinGeckoClient {
  private readonly cfg: CoinGeckoConfig;
  private readonly cache = sharedCache();

  constructor(cfg: CoinGeckoConfig) {
    this.cfg = cfg;
  }

  private async get(path: string, query: Record<string, string> = {}): Promise<unknown & FetchedAt> {
    const qs = new URLSearchParams(query).toString();
    const url = `${this.cfg.baseUrl}${path}${qs ? `?${qs}` : ""}`;
    const res = await requestJson({
      provider: PROVIDER,
      url,
      headers: { "x-cg-pro-api-key": this.cfg.apiKey },
      fetchImpl: this.cfg.fetchImpl,
      sleep: this.cfg.sleep,
      capture: this.cfg.capture,
    });
    return Object.assign({}, res.body as object, { fetchedAt: res.fetchedAt }) as unknown & FetchedAt;
  }

  private cached<T>(key: string, ttl: number, loader: () => Promise<T>): Promise<T> {
    if (this.cfg.useCache === false) return loader();
    return this.cache.getOrLoad(`cg:${key}`, ttl, loader);
  }

  /** Token metadata, price and FDV for a Solana mint. */
  async token(mint: string): Promise<{ raw: z.infer<typeof tokenSchema>; fetchedAt: string }> {
    return this.cached(`token:${mint}`, TTL.token, async () => {
      const body = await this.get(`/onchain/networks/${SOLANA}/tokens/${encodeURIComponent(mint)}`);
      return { raw: parse(tokenSchema, body), fetchedAt: body.fetchedAt };
    });
  }

  /** Pools for a token, sorted by the provider. The caller applies the pool policy. */
  async tokenPools(mint: string): Promise<{ pools: z.infer<typeof poolResourceSchema>[]; fetchedAt: string }> {
    return this.cached(`pools:${mint}`, TTL.pools, async () => {
      const body = await this.get(`/onchain/networks/${SOLANA}/tokens/${encodeURIComponent(mint)}/pools`, {
        include: "base_token,quote_token,dex",
        page: "1",
      });
      const parsed = parse(poolsListSchema, body);
      return { pools: parsed.data, fetchedAt: body.fetchedAt };
    });
  }

  async poolDetail(address: string): Promise<{ pool: z.infer<typeof poolResourceSchema>; fetchedAt: string }> {
    return this.cached(`pool:${address}`, TTL.poolDetail, async () => {
      const body = await this.get(`/onchain/networks/${SOLANA}/pools/${encodeURIComponent(address)}`, {
        include: "base_token,quote_token,dex",
      });
      return { pool: parse(poolDetailSchema, body).data, fetchedAt: body.fetchedAt };
    });
  }

  /** Daily OHLCV for a pool. Each row is [timestamp, open, high, low, close, volume]. */
  async poolOhlcvDaily(address: string, limit = 30): Promise<{ rows: number[][]; fetchedAt: string }> {
    return this.cached(`ohlcv:${address}:${limit}`, TTL.ohlcv, async () => {
      const body = await this.get(`/onchain/networks/${SOLANA}/pools/${encodeURIComponent(address)}/ohlcv/day`, {
        aggregate: "1",
        limit: String(limit),
        currency: "usd",
      });
      return { rows: parse(ohlcvSchema, body).data.attributes.ohlcv_list, fetchedAt: body.fetchedAt };
    });
  }

  /** Simple USD prices for several mints in one call. Missing mints are simply absent. */
  async simplePrices(mints: string[]): Promise<{ prices: Record<string, string | null>; fetchedAt: string }> {
    const key = [...mints].sort().join(",");
    return this.cached(`price:${key}`, TTL.price, async () => {
      const body = await this.get(`/onchain/simple/networks/${SOLANA}/token_price/${mints.map(encodeURIComponent).join(",")}`);
      return { prices: parse(simplePriceSchema, body).data.attributes.token_prices, fetchedAt: body.fetchedAt };
    });
  }
}

function parse<S extends z.ZodType>(schema: S, body: unknown): z.infer<S> {
  const result = schema.safeParse(body);
  if (!result.success) {
    throw new ProviderError(PROVIDER, "BAD_RESPONSE", `${PROVIDER} returned a response in an unexpected shape.`);
  }
  return result.data;
}

export function toNumberString(v: string | null | undefined): string | null {
  if (v === null || v === undefined) return null;
  const t = v.trim();
  return t === "" ? null : t;
}

export type CoinGeckoTokenResponse = z.infer<typeof tokenSchema>;
export type CoinGeckoPoolResource = z.infer<typeof poolResourceSchema>;
