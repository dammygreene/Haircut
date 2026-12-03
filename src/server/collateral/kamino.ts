import "server-only";
import { z } from "zod";
import { requestJson, ProviderError, type RawProviderResponse } from "@/server/providers/http";
import type { CollateralSource, ReserveEvidence } from "@/domain/collateral";

/**
 * Kamino Lend market reserves. The reserve configuration (maxLtv) is the evidence used for
 * VERIFIED_ACCEPTED / DELISTED_OR_DISABLED. The fetched response is returned as-is to the
 * classifier; this module never decides acceptance itself.
 */

const PROVIDER = "Kamino";
export const KAMINO_BASE_URL = "https://api.kamino.finance";
export const KAMINO_ENV = "mainnet-beta";

export const reserveSchema = z
  .object({
    reserve: z.string().min(32),
    liquidityToken: z.string(),
    liquidityTokenMint: z.string().min(32),
    maxLtv: z.string(),
  })
  .passthrough();

export interface KaminoFetchOptions {
  protocol: string;
  marketId: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  capture?: (raw: RawProviderResponse) => void;
}

export async function fetchKaminoReserves(opts: KaminoFetchOptions): Promise<CollateralSource> {
  const base = (opts.baseUrl ?? KAMINO_BASE_URL).replace(/\/$/, "");
  const path = `/kamino-market/${encodeURIComponent(opts.marketId)}/reserves/metrics`;
  const endpoint = `${base}${path}?env=${KAMINO_ENV}`;
  const evidenceUrl = endpoint;
  try {
    const res = await requestJson({
      provider: PROVIDER,
      url: endpoint,
      fetchImpl: opts.fetchImpl,
      sleep: opts.sleep,
      capture: opts.capture,
      timeoutMs: 15_000,
      retries: 2,
    });
    const parsed = z.array(z.unknown()).safeParse(res.body);
    if (!parsed.success) {
      return failed(opts, endpoint, evidenceUrl, res.fetchedAt, "BAD_RESPONSE", "Kamino returned a response that is not a reserve list.");
    }
    const reserves: ReserveEvidence[] = [];
    for (const item of parsed.data) {
      const r = reserveSchema.safeParse(item);
      if (!r.success) {
        // A single malformed entry must not hide the rest. Keep the structure and let the
        // classifier decide per mint; an unparseable entry for a mint yields NOT_VERIFIED there.
        reserves.push({ reserve: "", liquidityToken: "", liquidityTokenMint: "", maxLtv: "" });
        continue;
      }
      reserves.push({
        reserve: r.data.reserve,
        liquidityToken: r.data.liquidityToken,
        liquidityTokenMint: r.data.liquidityTokenMint,
        maxLtv: r.data.maxLtv,
      });
    }
    return { ok: true, protocol: opts.protocol, marketId: opts.marketId, endpoint, evidenceUrl, fetchedAt: res.fetchedAt, reserves };
  } catch (err) {
    if (err instanceof ProviderError) {
      return failed(opts, endpoint, evidenceUrl, new Date().toISOString(), err.code, err.message);
    }
    throw err;
  }
}

function failed(
  opts: KaminoFetchOptions,
  endpoint: string,
  evidenceUrl: string,
  fetchedAt: string,
  code: string,
  message: string,
): CollateralSource {
  return { ok: false, protocol: opts.protocol, marketId: opts.marketId, endpoint, evidenceUrl, fetchedAt, code, message };
}
