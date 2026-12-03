import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CoinGeckoClient } from "@/server/providers/coingecko";
import { getQuoteOnly } from "@/server/providers/jupiter";
import { ProviderError, backoffDelayMs, codeForStatus, requestJson } from "@/server/providers/http";

const fixture = (rel: string) => JSON.parse(readFileSync(join(process.cwd(), "tests/fixtures", rel), "utf8"));

/** Serves a fixed body for any URL; records every requested URL and header. */
function fakeFetch(body: unknown, status = 200, headers: Record<string, string> = {}) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const impl = (async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), headers: (init?.headers ?? {}) as Record<string, string> });
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

const noSleep = async () => {};

describe("CoinGecko adapter, replaying recorded fixtures", () => {
  it("parses the SOL token and reads the key only from a header", async () => {
    const f = fakeFetch(fixture("coingecko/sol-token.json"));
    const client = new CoinGeckoClient({ baseUrl: "https://example.test/api/v3", apiKey: "SECRET-KEY", fetchImpl: f.impl, sleep: noSleep, useCache: false });
    const { raw, fetchedAt } = await client.token("So11111111111111111111111111111111111111112");
    expect(raw.data.attributes.symbol).toBe("SOL");
    expect(raw.data.attributes.price_usd).toBe("65.0349791671");
    expect(fetchedAt).toMatch(/T/);
    expect(f.calls[0]?.url).not.toContain("SECRET-KEY");
    expect(f.calls[0]?.headers["x-cg-pro-api-key"]).toBe("SECRET-KEY");
  });

  it("parses the top pools list", async () => {
    const f = fakeFetch(fixture("coingecko/sol-top-pools.json"));
    const client = new CoinGeckoClient({ baseUrl: "https://example.test/api/v3", apiKey: "k", fetchImpl: f.impl, sleep: noSleep, useCache: false });
    const { pools } = await client.tokenPools("So11111111111111111111111111111111111111112");
    expect(pools.length).toBeGreaterThan(1);
    expect(pools.map((p) => p.attributes.address)).toContain("Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE");
  });

  it("parses the OHLCV day series as numeric rows", async () => {
    const f = fakeFetch(fixture("coingecko/pool-8cMg-ohlcv-day.json"));
    const client = new CoinGeckoClient({ baseUrl: "https://example.test/api/v3", apiKey: "k", fetchImpl: f.impl, sleep: noSleep, useCache: false });
    const { rows } = await client.poolOhlcvDaily("8cMgHPCdGTUxRgxtbBWss47dVK7Qeqi6F6Y4sPmDkatZ", 2);
    expect(rows[0]).toHaveLength(6);
    expect(typeof rows[0]?.[4]).toBe("number");
  });

  it("parses simple token prices and keeps a null for a missing value", async () => {
    const f = fakeFetch({ data: { attributes: { token_prices: { A: "1.5", B: null } } } });
    const client = new CoinGeckoClient({ baseUrl: "https://example.test/api/v3", apiKey: "k", fetchImpl: f.impl, sleep: noSleep, useCache: false });
    const { prices } = await client.simplePrices(["A", "B"]);
    expect(prices).toEqual({ A: "1.5", B: null });
  });

  it("rejects a response in an unexpected shape rather than guessing", async () => {
    const f = fakeFetch({ unexpected: true });
    const client = new CoinGeckoClient({ baseUrl: "https://example.test/api/v3", apiKey: "k", fetchImpl: f.impl, sleep: noSleep, useCache: false });
    await expect(client.token("x")).rejects.toMatchObject({ code: "BAD_RESPONSE" });
  });

  it("surfaces an authentication failure without retrying it", async () => {
    const f = fakeFetch({ error: "denied" }, 401);
    const client = new CoinGeckoClient({ baseUrl: "https://example.test/api/v3", apiKey: "bad", fetchImpl: f.impl, sleep: noSleep, useCache: false });
    await expect(client.token("x")).rejects.toMatchObject({ code: "AUTH", retryable: false });
    expect(f.calls).toHaveLength(1);
  });
});

describe("Jupiter quote-only adapter", () => {
  const cfg = (impl: typeof fetch) => ({ baseUrl: "https://example.test/swap/v2", apiKey: "", fetchImpl: impl, sleep: noSleep });

  it("returns the recorded quote and never sends a taker", async () => {
    const f = fakeFetch(fixture("jupiter/order-sol-to-usdc-1sol.json"));
    const q = await getQuoteOnly(cfg(f.impl), {
      inputMint: "So11111111111111111111111111111111111111112",
      outputMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
      amountRaw: "1000000000",
    });
    expect(q.outAmountRaw).toBe("64537371");
    expect(f.calls[0]?.url).not.toContain("taker");
    expect(f.calls[0]?.url).toContain("/order?");
  });

  it("refuses a response that contains a transaction", async () => {
    const body = { ...fixture("jupiter/order-sol-to-usdc-1sol.json"), transaction: "BASE64TX" };
    const f = fakeFetch(body);
    await expect(
      getQuoteOnly(cfg(f.impl), { inputMint: "a", outputMint: "b", amountRaw: "1" }),
    ).rejects.toMatchObject({ code: "BAD_RESPONSE" });
  });

  it("reports NO_ROUTE for a zero output rather than a zero price", async () => {
    const body = { ...fixture("jupiter/order-sol-to-usdc-1sol.json"), outAmount: "0" };
    const f = fakeFetch(body);
    await expect(
      getQuoteOnly(cfg(f.impl), {
        inputMint: "So11111111111111111111111111111111111111112",
        outputMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
        amountRaw: "1000000000",
      }),
    ).rejects.toMatchObject({ code: "NO_ROUTE" });
  });

  it("rejects a quote for a different amount or pair than requested", async () => {
    const f = fakeFetch(fixture("jupiter/order-sol-to-usdc-1sol.json"));
    await expect(
      getQuoteOnly(cfg(f.impl), {
        inputMint: "So11111111111111111111111111111111111111112",
        outputMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
        amountRaw: "2000000000",
      }),
    ).rejects.toMatchObject({ code: "BAD_RESPONSE" });
  });

  it("rejects a non-integer amount before any network call", async () => {
    const f = fakeFetch({});
    await expect(
      getQuoteOnly(cfg(f.impl), { inputMint: "a", outputMint: "b", amountRaw: "1.5" }),
    ).rejects.toBeInstanceOf(ProviderError);
    expect(f.calls).toHaveLength(0);
  });
});

describe("shared HTTP client", () => {
  it("retries a 500 and then succeeds", async () => {
    let n = 0;
    const impl = (async () => {
      n += 1;
      return n === 1
        ? new Response("oops", { status: 500 })
        : new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } });
    }) as unknown as typeof fetch;
    const res = await requestJson({ provider: "T", url: "https://x.test", fetchImpl: impl, sleep: noSleep, retries: 2 });
    expect(res.body).toEqual({ ok: true });
    expect(n).toBe(2);
  });

  it("gives up after the retry budget with a retryable error", async () => {
    const impl = (async () => new Response("down", { status: 503 })) as unknown as typeof fetch;
    await expect(requestJson({ provider: "T", url: "https://x.test", fetchImpl: impl, sleep: noSleep, retries: 1 })).rejects.toMatchObject({
      code: "UPSTREAM",
      retryable: true,
    });
  });

  it("maps a network failure to NETWORK without leaking the underlying message", async () => {
    const impl = (async () => {
      throw new TypeError("getaddrinfo ENOTFOUND secret-host.internal");
    }) as unknown as typeof fetch;
    const err = await requestJson({ provider: "T", url: "https://x.test", fetchImpl: impl, sleep: noSleep, retries: 0 }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ProviderError);
    expect((err as ProviderError).code).toBe("NETWORK");
    expect((err as ProviderError).message).not.toContain("secret-host");
  });

  it("maps statuses to stable codes", () => {
    expect(codeForStatus(401)).toBe("AUTH");
    expect(codeForStatus(404)).toBe("NOT_FOUND");
    expect(codeForStatus(429)).toBe("RATE_LIMITED");
    expect(codeForStatus(502)).toBe("UPSTREAM");
    expect(codeForStatus(400)).toBe("BAD_RESPONSE");
  });

  it("backoff grows and is capped", () => {
    expect(backoffDelayMs(0, () => 0)).toBe(400);
    expect(backoffDelayMs(1, () => 0)).toBe(800);
    expect(backoffDelayMs(10, () => 0)).toBe(8000);
  });
});
