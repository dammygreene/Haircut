import "server-only";

/**
 * Small in-process TTL cache with request de-duplication. Concurrent callers asking for the same
 * key share one upstream request. This is per server instance; it is a cost and rate-limit
 * control, not a source of truth, and every cached value still carries its fetch time.
 */

interface Entry<T> {
  value: T;
  expiresAt: number;
}

export class TtlCache {
  private readonly values = new Map<string, Entry<unknown>>();
  private readonly inflight = new Map<string, Promise<unknown>>();
  private readonly maxEntries: number;

  constructor(maxEntries = 500) {
    this.maxEntries = maxEntries;
  }

  async getOrLoad<T>(key: string, ttlMs: number, loader: () => Promise<T>, now: () => number = Date.now): Promise<T> {
    const hit = this.values.get(key) as Entry<T> | undefined;
    if (hit && hit.expiresAt > now()) return hit.value;

    const pending = this.inflight.get(key) as Promise<T> | undefined;
    if (pending) return pending;

    const promise = (async () => {
      try {
        const value = await loader();
        this.set(key, value, ttlMs, now);
        return value;
      } finally {
        this.inflight.delete(key);
      }
    })();
    this.inflight.set(key, promise);
    return promise;
  }

  set<T>(key: string, value: T, ttlMs: number, now: () => number = Date.now): void {
    if (this.values.size >= this.maxEntries) {
      const oldest = this.values.keys().next().value;
      if (oldest !== undefined) this.values.delete(oldest);
    }
    this.values.set(key, { value, expiresAt: now() + ttlMs });
  }

  clear(): void {
    this.values.clear();
    this.inflight.clear();
  }
}

const globalForCache = globalThis as unknown as { __haircutCache?: TtlCache };

export function sharedCache(): TtlCache {
  if (!globalForCache.__haircutCache) globalForCache.__haircutCache = new TtlCache();
  return globalForCache.__haircutCache;
}
