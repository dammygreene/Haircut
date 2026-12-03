import "server-only";
import { z } from "zod";
import { getEnv } from "@/server/env";
import { ProviderError, requestJson, type RawProviderResponse } from "@/server/providers/http";

/**
 * Jupiter Swap V2, quote-only. This adapter calls GET /order with NO taker, so Jupiter returns
 * a quote without a transaction. The adapter rejects any response that contains a transaction,
 * and nothing in this codebase signs or submits a swap. The quote is evidence of executable
 * liquidity at one moment, never a live price.
 */

const PROVIDER = "Jupiter";

export const orderSchema = z.object({
  inAmount: z.string(),
  outAmount: z.string(),
  priceImpactPct: z.string().nullable().optional(),
  swapMode: z.string().optional(),
  router: z.string().nullable().optional(),
  mode: z.string().nullable().optional(),
  requestId: z.string().nullable().optional(),
  inputMint: z.string(),
  outputMint: z.string(),
  transaction: z.unknown().nullable().optional(),
  taker: z.unknown().nullable().optional(),
  swapUsdValue: z.union([z.string(), z.number()]).nullable().optional(),
  routePlan: z
    .array(
      z.object({
        percent: z.number().optional(),
        swapInfo: z
          .object({
            label: z.string().nullable().optional(),
            ammKey: z.string().nullable().optional(),
          })
          .partial()
          .optional(),
      }),
    )
    .optional(),
});

export interface JupiterQuote {
  inputMint: string;
  outputMint: string;
  inAmountRaw: string;
  outAmountRaw: string;
  priceImpactPct: string | null;
  router: string | null;
  routeLabels: string[];
  requestId: string | null;
  swapUsdValue: string | null;
  fetchedAt: string;
}

export interface JupiterConfig {
  baseUrl: string;
  apiKey: string;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  capture?: (raw: RawProviderResponse) => void;
}

export function jupiterConfigFromEnv(): JupiterConfig {
  const env = getEnv();
  return { baseUrl: env.JUPITER_API_BASE_URL.replace(/\/$/, ""), apiKey: env.JUPITER_API_KEY };
}

/**
 * Request an ExactIn quote. `amountRaw` is an integer string in the input token's base units.
 * Throws ProviderError on any failure. A result without a route is NO_ROUTE, which is a
 * legitimate "no executable quote" answer and must be shown as unavailable, not as zero.
 */
export async function getQuoteOnly(
  cfg: JupiterConfig,
  params: { inputMint: string; outputMint: string; amountRaw: string; slippageBps?: number },
): Promise<JupiterQuote> {
  if (!/^[1-9][0-9]*$/.test(params.amountRaw)) {
    throw new ProviderError(PROVIDER, "BAD_RESPONSE", "Quote amount must be a positive integer in base units.");
  }
  const qs = new URLSearchParams({
    inputMint: params.inputMint,
    outputMint: params.outputMint,
    amount: params.amountRaw,
    slippageBps: String(params.slippageBps ?? 50),
    // Quote-only: no taker, so Jupiter must not build a transaction.
  });
  const headers: Record<string, string> = {};
  if (cfg.apiKey.trim()) headers["x-api-key"] = cfg.apiKey;

  const res = await requestJson({
    provider: PROVIDER,
    url: `${cfg.baseUrl}/order?${qs.toString()}`,
    headers,
    fetchImpl: cfg.fetchImpl,
    sleep: cfg.sleep,
    capture: cfg.capture,
    timeoutMs: 8_000,
    retries: 1,
  });

  const parsed = orderSchema.safeParse(res.body);
  if (!parsed.success) {
    throw new ProviderError(PROVIDER, "BAD_RESPONSE", `${PROVIDER} returned a quote in an unexpected shape.`);
  }
  const body = parsed.data;

  if (body.transaction !== undefined && body.transaction !== null) {
    throw new ProviderError(PROVIDER, "BAD_RESPONSE", "Quote-only request unexpectedly returned a transaction; refusing to use it.");
  }
  // The quote must answer exactly the question asked. A different amount or pair means the
  // output cannot be attributed to this sale, so it is rejected rather than valued.
  if (body.inAmount !== params.amountRaw || body.inputMint !== params.inputMint || body.outputMint !== params.outputMint) {
    throw new ProviderError(PROVIDER, "BAD_RESPONSE", "Quote does not match the requested amount or pair; refusing to use it.");
  }
  if (!body.outAmount || body.outAmount === "0") {
    throw new ProviderError(PROVIDER, "NO_ROUTE", "No executable route was returned for this pair and amount.");
  }

  return {
    inputMint: body.inputMint,
    outputMint: body.outputMint,
    inAmountRaw: body.inAmount,
    outAmountRaw: body.outAmount,
    priceImpactPct: body.priceImpactPct ?? null,
    router: body.router ?? body.mode ?? null,
    routeLabels: (body.routePlan ?? []).map((r) => r.swapInfo?.label ?? "unlabelled").filter(Boolean),
    requestId: body.requestId ?? null,
    swapUsdValue: body.swapUsdValue === undefined || body.swapUsdValue === null ? null : String(body.swapUsdValue),
    fetchedAt: res.fetchedAt,
  };
}
