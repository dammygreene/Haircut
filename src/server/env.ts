import "server-only";
import { z } from "zod";

/**
 * Server environment, validated once. Error messages name variables but never echo values,
 * so secrets cannot leak through validation failures.
 */
const schema = z.object({
  NEXT_PUBLIC_APP_URL: z.url().default("http://localhost:3000"),
  APP_ENV: z.enum(["local", "preview", "production"]).default("local"),
  SNAPSHOT_STALE_AFTER_MINUTES: z.coerce.number().int().min(5).max(60 * 24 * 7).default(180),

  DATABASE_URL: z.string().default(""),

  COINGECKO_API_BASE_URL: z.url().default("https://pro-api.coingecko.com/api/v3"),
  COINGECKO_API_KEY: z.string().default(""),

  JUPITER_API_BASE_URL: z.url().default("https://api.jup.ag/swap/v2"),
  JUPITER_API_KEY: z.string().default(""),

  SOLANA_CLUSTER: z.enum(["devnet", "mainnet-beta"]).default("devnet"),
  SOLANA_RPC_URL: z.url().default("https://api.devnet.solana.com"),
  SOLANA_EXPLORER_BASE_URL: z.url().default("https://explorer.solana.com"),

  /** Ingestion signing key (base58 secret or JSON array). Required to capture live evidence. */
  HAIRCUT_EVIDENCE_SIGNING_KEY: z.string().default(""),
  /** Trusted ingestion public key. Publishing accepts only evidence signed by this key. */
  HAIRCUT_EVIDENCE_PUBLIC_KEY: z.string().default(""),
  /** Evidence older than this, at publish time, is rejected. */
  ATTESTATION_MAX_EVIDENCE_AGE_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),

  HAIRCUT_PUBLISHER_SECRET_KEY: z.string().default(""),
  HAIRCUT_PUBLISHER_PUBLIC_KEY: z.string().default(""),
  ATTESTATION_PUBLISHING: z.enum(["disabled", "enabled"]).default("disabled"),

  CRON_SECRET: z.string().default(""),
  RATE_LIMIT_SALT: z.string().min(8).default("local-development-salt"),
});

export type ServerEnv = z.infer<typeof schema>;

export class EnvError extends Error {
  constructor(issues: string[]) {
    super(`Invalid server configuration: ${issues.join("; ")}`);
    this.name = "EnvError";
  }
}

let cached: ServerEnv | null = null;

export function getEnv(): ServerEnv {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
    throw new EnvError(issues);
  }
  cached = parsed.data;
  return cached;
}

/** Test helper: clears the memoised environment. */
export function resetEnvForTests(): void {
  cached = null;
}

export function hasCoinGeckoKey(env: ServerEnv = getEnv()): boolean {
  return env.COINGECKO_API_KEY.trim().length > 0;
}
