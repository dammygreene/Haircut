import "server-only";
import type { ServerEnv } from "@/server/env";
import { getEnv } from "@/server/env";
import { parseSecret } from "@/server/attestation/publisher";
import bs58 from "bs58";
import { EvidenceCollector, type IngestionSource } from "./collector";

/**
 * Trusted runtime configuration for provenance. A policy is built from the validated server
 * environment, never from a stored assessment. Assessment fields cannot widen a policy.
 */

/** The only hosts that production evidence may come from. Fixed in code, not configurable. */
export const PRODUCTION_HOSTS: Readonly<Record<string, readonly string[]>> = {
  CoinGecko: ["pro-api.coingecko.com"],
  Jupiter: ["api.jup.ag", "lite-api.jup.ag"],
  Kamino: ["api.kamino.finance"],
};

export interface ProvenancePolicy {
  /** Evidence must carry exactly this environment name. */
  environment: string;
  /** Ingestion public keys this policy trusts. */
  trustedKeys: Uint8Array[];
  /** Ingestion sources this policy accepts. */
  allowedIngestion: readonly IngestionSource[];
  /** Hosts each provider's evidence may come from. */
  allowedHosts: Readonly<Record<string, readonly string[]>>;
  maxEvidenceAgeMs: number;
}

/** Returns every production requirement that the environment violates. Empty means compliant. */
export function productionViolations(env: ServerEnv): string[] {
  const v: string[] = [];
  if (!/^postgres(ql)?:\/\//.test(env.DATABASE_URL.trim())) {
    v.push("DATABASE_URL must be a PostgreSQL URL. The embedded PGlite database is not allowed in production.");
  }
  if (!env.COINGECKO_API_KEY.trim()) v.push("COINGECKO_API_KEY is required.");
  if (!hostAllowed(env.COINGECKO_API_BASE_URL, "CoinGecko")) v.push("COINGECKO_API_BASE_URL must be https on an allowed CoinGecko host.");
  if (!hostAllowed(env.JUPITER_API_BASE_URL, "Jupiter")) v.push("JUPITER_API_BASE_URL must be https on an allowed Jupiter host.");
  if (!isHttps(env.SOLANA_RPC_URL)) v.push("SOLANA_RPC_URL must be https.");
  if (!isHttps(env.NEXT_PUBLIC_APP_URL)) v.push("NEXT_PUBLIC_APP_URL must be https.");
  if (!env.HAIRCUT_EVIDENCE_SIGNING_KEY.trim()) v.push("HAIRCUT_EVIDENCE_SIGNING_KEY is required.");
  if (!env.HAIRCUT_EVIDENCE_PUBLIC_KEY.trim()) v.push("HAIRCUT_EVIDENCE_PUBLIC_KEY is required.");
  if (env.RATE_LIMIT_SALT === "local-development-salt") v.push("RATE_LIMIT_SALT must be set to a production value.");
  if (!env.CRON_SECRET.trim()) v.push("CRON_SECRET is required.");
  if (env.ATTESTATION_PUBLISHING === "enabled" && !env.HAIRCUT_PUBLISHER_SECRET_KEY.trim()) {
    v.push("HAIRCUT_PUBLISHER_SECRET_KEY is required when publishing is enabled.");
  }
  return v;
}

export class ConfigurationError extends Error {
  readonly violations: string[];
  constructor(violations: string[]) {
    super(`Production configuration is not acceptable: ${violations.join(" ")}`);
    this.name = "ConfigurationError";
    this.violations = violations;
  }
}

export function assertProductionConfig(env: ServerEnv = getEnv()): void {
  if (env.APP_ENV !== "production") return;
  const v = productionViolations(env);
  if (v.length > 0) throw new ConfigurationError(v);
}

function isHttps(url: string): boolean {
  try {
    return new URL(url).protocol === "https:";
  } catch {
    return false;
  }
}

function hostAllowed(url: string, provider: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && (PRODUCTION_HOSTS[provider] ?? []).includes(u.hostname);
  } catch {
    return false;
  }
}

/** Signing identity for live capture. Throws if no ingestion key is configured. */
export function liveCollector(env: ServerEnv = getEnv()): EvidenceCollector {
  if (!env.HAIRCUT_EVIDENCE_SIGNING_KEY.trim()) {
    throw new ConfigurationError(["HAIRCUT_EVIDENCE_SIGNING_KEY is required to capture live evidence."]);
  }
  const signer = parseSecret(env.HAIRCUT_EVIDENCE_SIGNING_KEY);
  const trusted = parseTrustedKeys(env.HAIRCUT_EVIDENCE_PUBLIC_KEY).map((k) => bs58.encode(k));
  if (!trusted.includes(signer.publicKey.toBase58())) {
    throw new ConfigurationError(["HAIRCUT_EVIDENCE_SIGNING_KEY is not in HAIRCUT_EVIDENCE_PUBLIC_KEY, so its evidence would be refused."]);
  }
  return new EvidenceCollector({ ingestionSource: "live-http", environment: env.APP_ENV, signer });
}

/**
 * Publishing policy from runtime configuration. Accepts only live-http evidence, from this
 * environment, from production hosts, signed by the configured ingestion key. Recorded and
 * test evidence are never accepted here.
 */
/**
 * Trusted ingestion public keys: a comma-separated list in HAIRCUT_EVIDENCE_PUBLIC_KEY. More than one
 * key is allowed only during a rotation window (docs/operations/INGESTION_KEY_ROTATION.md).
 */
export function parseTrustedKeys(raw: string): Uint8Array[] {
  const parts = raw.split(",").map((s) => s.trim()).filter(Boolean);
  if (parts.length === 0) throw new ConfigurationError(["HAIRCUT_EVIDENCE_PUBLIC_KEY is required to verify evidence."]);
  const seen = new Set<string>();
  return parts.map((p) => {
    let bytes: Uint8Array;
    try {
      bytes = bs58.decode(p);
    } catch {
      throw new ConfigurationError(["HAIRCUT_EVIDENCE_PUBLIC_KEY contains a value that is not valid base58."]);
    }
    if (bytes.length !== 32) throw new ConfigurationError(["Every HAIRCUT_EVIDENCE_PUBLIC_KEY entry must be 32 bytes."]);
    if (seen.has(p)) throw new ConfigurationError(["HAIRCUT_EVIDENCE_PUBLIC_KEY lists the same key twice."]);
    seen.add(p);
    return bytes;
  });
}

export function runtimePolicy(env: ServerEnv = getEnv()): ProvenancePolicy {
  assertProductionConfig(env);
  return {
    environment: env.APP_ENV,
    trustedKeys: parseTrustedKeys(env.HAIRCUT_EVIDENCE_PUBLIC_KEY),
    allowedIngestion: ["live-http"],
    allowedHosts: PRODUCTION_HOSTS,
    maxEvidenceAgeMs: env.ATTESTATION_MAX_EVIDENCE_AGE_SECONDS * 1000,
  };
}
