import "server-only";
import { describeError } from "@/server/diagnostics/describe-error";
import { openDatabase } from "@/server/db/client";
import { applyMigrations } from "@/server/db/migrate";
import { getEnv } from "@/server/env";
import { Web3Rpc } from "@/server/attestation/rpc";
import { publisherFromEnv } from "@/server/attestation/publisher";
import { requestAttestation, verifyAndRecord } from "@/server/attestation/service";
import { runtimePolicy } from "@/server/provenance/policy";

/**
 * Publishes (or resumes) the Memo attestation for one assessment, then verifies it on-chain.
 * Usage: npm run attest -- --id <assessmentPublicId> [--verify-only]
 * Requires ATTESTATION_PUBLISHING=enabled, a publisher key and a reachable SOLANA_RPC_URL.
 */
function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const id = arg("id");
  if (!id) throw new Error("Pass --id <assessment public id>.");
  const env = getEnv();
  const handle = await openDatabase(env.DATABASE_URL);
  try {
    await applyMigrations(handle);
    const rpc = new Web3Rpc(env.SOLANA_RPC_URL, env.SOLANA_CLUSTER);
    await rpc.assertCluster();
    const deps = {
      policy: runtimePolicy(env),
      db: handle.db,
      rpc,
      publisher: publisherFromEnv(),
      publishingEnabled: env.ATTESTATION_PUBLISHING === "enabled",
      explorerBaseUrl: env.SOLANA_EXPLORER_BASE_URL,
    };
    const view = process.argv.includes("--verify-only")
      ? await verifyAndRecord(deps, id)
      : await requestAttestation(deps, id);
    console.log(JSON.stringify(view, null, 2));
    if (view.state !== "ONCHAIN VERIFIED") process.exitCode = 2;
  } finally {
    await handle.close();
  }
}

main().catch((err: unknown) => {
  console.error("Attestation failed:", describeError(err));
  process.exit(1);
});
