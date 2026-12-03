import "server-only";
import { openDatabase } from "@/server/db/client";
import { applyMigrations } from "@/server/db/migrate";
import { getEnv } from "@/server/env";
import { refreshAsset } from "@/server/pipeline/refresh";
import { recordedSources } from "@/server/pipeline/sources";
import { COLLATERAL_MARKETS } from "@/server/collateral/registry";
import { SOLANA_MINTS } from "@/domain/methodology";

/**
 * Seeds the database from the recorded fixtures (tests/fixtures). Results are stored as
 * dataMode "recorded" and are labelled that way everywhere. Nothing here calls a live provider.
 */
async function main() {
  const env = getEnv();
  const handle = await openDatabase(env.DATABASE_URL);
  try {
    await applyMigrations(handle);
    const out = await refreshAsset(handle.db, recordedSources(), { mint: SOLANA_MINTS.SOL, runKey: "recorded-seed-v1" });
    console.log(`Seeded recorded SOL assessment (${COLLATERAL_MARKETS.length} collateral market(s)):`);
    console.log(JSON.stringify(out, null, 2));
  } finally {
    await handle.close();
  }
}

main().catch((err: unknown) => {
  console.error("Seed failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
