import "server-only";
import { describeError } from "@/server/diagnostics/describe-error";
import { openDatabase } from "@/server/db/client";
import { applyMigrations } from "@/server/db/migrate";
import { getEnv } from "@/server/env";
import { refreshAsset } from "@/server/pipeline/refresh";
import { assertLiveConfigured, liveSources } from "@/server/pipeline/sources";
import { assertProductionConfig } from "@/server/provenance/policy";
import { SOLANA_MINTS } from "@/domain/methodology";

/**
 * Live refresh for one asset. Usage: npm run refresh -- [--mint <mint>] [--run-key <key>]
 * The default run key is the UTC hour, so retries within the hour replay the stored result
 * instead of creating a second assessment.
 */
function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  assertLiveConfigured();
  const env = getEnv();
  assertProductionConfig(env);
  const mint = arg("mint") ?? SOLANA_MINTS.SOL;
  const runKey = arg("run-key") ?? `scheduled-${new Date().toISOString().slice(0, 13)}`;
  const handle = await openDatabase(env.DATABASE_URL);
  try {
    await applyMigrations(handle);
    const out = await refreshAsset(handle.db, liveSources(), { mint, runKey });
    console.log(JSON.stringify(out, null, 2));
    if (out.kind === "failed") process.exitCode = 2;
  } finally {
    await handle.close();
  }
}

main().catch((err: unknown) => {
  console.error("Refresh failed:", describeError(err));
  process.exit(1);
});
