import "server-only";

/**
 * Shared HTTP client for provider adapters. Responsibilities:
 *  - hard timeout on every request
 *  - retry transient failures (network, timeout, 5xx, 429) with exponential backoff and jitter
 *  - honour Retry-After on 429 up to a ceiling
 *  - never retry authentication, permission or not-found errors
 *  - produce ProviderError values with stable codes and no secrets
 */

export type ProviderErrorCode =
  | "AUTH"
  | "NOT_FOUND"
  | "RATE_LIMITED"
  | "UPSTREAM"
  | "TIMEOUT"
  | "NETWORK"
  | "BAD_RESPONSE"
  | "NO_ROUTE"
  | "NOT_CONFIGURED";

export class ProviderError extends Error {
  readonly provider: string;
  readonly code: ProviderErrorCode;
  readonly status: number | null;
  readonly retryable: boolean;

  constructor(provider: string, code: ProviderErrorCode, message: string, status: number | null = null) {
    super(message);
    this.name = "ProviderError";
    this.provider = provider;
    this.code = code;
    this.status = status;
    this.retryable = code === "RATE_LIMITED" || code === "UPSTREAM" || code === "TIMEOUT" || code === "NETWORK";
  }
}

/** A raw response exactly as received, before any parsing. Provenance is built from this. */
export interface RawProviderResponse {
  provider: string;
  url: string;
  status: number;
  rawBody: string;
  fetchedAt: string;
}

export interface HttpRequest {
  provider: string;
  url: string;
  /** Receives every response that arrives, including failures. Headers are never passed. */
  capture?: (raw: RawProviderResponse) => void;
  headers?: Record<string, string>;
  timeoutMs?: number;
  /** Number of retries after the first attempt. */
  retries?: number;
  /** Injected for tests. Defaults to global fetch. */
  fetchImpl?: typeof fetch;
  /** Injected for tests. Milliseconds. */
  sleep?: (ms: number) => Promise<void>;
  /** Injected for tests. Returns a value in [0, 1). */
  random?: () => number;
}

export interface HttpResult {
  status: number;
  body: unknown;
  fetchedAt: string;
}

const MAX_RETRY_AFTER_MS = 10_000;
const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_RETRIES = 2;

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function backoffDelayMs(attempt: number, random: () => number): number {
  const base = 400 * 2 ** attempt;
  const jitter = Math.floor(random() * 250);
  return Math.min(base + jitter, 8_000);
}

function parseRetryAfter(value: string | null): number | null {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.round(seconds * 1000);
  const date = Date.parse(value);
  if (!Number.isNaN(date)) return Math.max(0, date - Date.now());
  return null;
}

/** Map a non-success HTTP status to a provider error code. */
export function codeForStatus(status: number): ProviderErrorCode {
  if (status === 401 || status === 403) return "AUTH";
  if (status === 404) return "NOT_FOUND";
  if (status === 429) return "RATE_LIMITED";
  if (status >= 500) return "UPSTREAM";
  return "BAD_RESPONSE";
}

export async function requestJson(req: HttpRequest): Promise<HttpResult> {
  const fetchImpl = req.fetchImpl ?? fetch;
  const sleep = req.sleep ?? defaultSleep;
  const random = req.random ?? Math.random;
  const timeoutMs = req.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const retries = req.retries ?? DEFAULT_RETRIES;

  let lastError: ProviderError | null = null;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    if (attempt > 0) {
      const delay = lastError?.code === "RATE_LIMITED" && lastError.status === 429 ? retryAfterHint.get(req) ?? 0 : 0;
      await sleep(Math.max(delay, backoffDelayMs(attempt - 1, random)));
    }
    try {
      const res = await fetchImpl(req.url, {
        method: "GET",
        headers: { Accept: "application/json", ...(req.headers ?? {}) },
        signal: AbortSignal.timeout(timeoutMs),
        cache: "no-store",
      });
      const rawBody = await res.text();
      const fetchedAt = new Date().toISOString();
      req.capture?.({ provider: req.provider, url: req.url, status: res.status, rawBody, fetchedAt });

      if (res.ok) {
        let body: unknown;
        try {
          body = JSON.parse(rawBody);
        } catch {
          throw new ProviderError(req.provider, "BAD_RESPONSE", `${req.provider} returned a body that is not JSON.`, res.status);
        }
        return { status: res.status, body, fetchedAt };
      }

      const code = codeForStatus(res.status);
      const message = `${req.provider} responded with HTTP ${res.status}.`;
      const error = new ProviderError(req.provider, code, message, res.status);
      if (res.status === 429) {
        const hint = parseRetryAfter(res.headers.get("retry-after"));
        if (hint !== null) retryAfterHint.set(req, Math.min(hint, MAX_RETRY_AFTER_MS));
      }
      if (!error.retryable) throw error;
      lastError = error;
    } catch (err) {
      if (err instanceof ProviderError) {
        if (!err.retryable) throw err;
        lastError = err;
        continue;
      }
      const isTimeout = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
      lastError = new ProviderError(
        req.provider,
        isTimeout ? "TIMEOUT" : "NETWORK",
        isTimeout ? `${req.provider} did not respond within ${timeoutMs} ms.` : `${req.provider} could not be reached.`,
      );
    }
  }

  throw lastError ?? new ProviderError(req.provider, "NETWORK", `${req.provider} could not be reached.`);
}

/** Retry-After hints keyed by request object, scoped to one call. */
const retryAfterHint = new WeakMap<HttpRequest, number>();
