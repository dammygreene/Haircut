import { describe, expect, it } from "vitest";
import { Keypair, VersionedTransaction } from "@solana/web3.js";
import bs58 from "bs58";
import { sql } from "drizzle-orm";
import { openPglite, type Db } from "@/server/db/client";
import { applyMigrations } from "@/server/db/migrate";
import { assessments, attestations } from "@/server/db/schema";
import { refreshAsset, type PipelineSources } from "@/server/pipeline/refresh";
import { CoinGeckoClient } from "@/server/providers/coingecko";
import { getQuoteOnly } from "@/server/providers/jupiter";
import { fetchKaminoReserves } from "@/server/collateral/kamino";
import { COLLATERAL_MARKETS } from "@/server/collateral/registry";
import { requestAttestation, verifyOnchain, getAttestationView, AttestationRequestError, type PublishDeps } from "@/server/attestation/service";
import { findAttestationForAssessment } from "@/server/db/repo";
import { assessmentDigest } from "@/domain/report";
import { MEMO_PROGRAM_CURRENT } from "@/server/attestation/constants";
import type { SignatureStatus, SolanaRpc, FetchedTransaction } from "@/server/attestation/rpc";
import { SOLANA_MINTS } from "@/domain/methodology";
import { fixtureTransport, noSleep, syntheticCompleteFetch } from "./transport";
import { buildMemoPayload } from "@/domain/canonical";

/**
 * Attestation tests against an in-memory ledger. The ledger decodes and stores real serialized
 * transactions, so signature, memo and program checks run against real bytes. This proves the
 * logic. It is NOT a devnet proof; that is recorded separately as not run in the report.
 */


class LedgerRpc implements SolanaRpc {
  readonly cluster = "devnet";
  height = 1000;
  blockhashValidUntil = 1150;
  sent: string[] = [];
  sendFailure: Error | null = null;
  /** Signatures the ledger has accepted, with status. */
  txs = new Map<string, { raw: Uint8Array; slot: number; err: unknown | null; confirmed: boolean }>();
  autoConfirm = true;
  private seq = 0;

  async getLatestBlockhash() {
    return { blockhash: "11111111111111111111111111111111", lastValidBlockHeight: this.blockhashValidUntil };
  }
  async getBlockHeight() {
    return this.height;
  }
  async sendRawTransaction(raw: Uint8Array): Promise<string> {
    if (this.sendFailure) throw this.sendFailure;
    const tx = VersionedTransaction.deserialize(raw);
    const sig = bs58.encode(tx.signatures[0]!);
    this.sent.push(sig);
    this.seq += 1;
    // autoConfirm=false models a transaction the network drops: it is never seen (status null).
    if (this.autoConfirm) this.txs.set(sig, { raw, slot: 500 + this.seq, err: null, confirmed: true });
    return sig;
  }
  async getSignatureStatus(signature: string): Promise<SignatureStatus | null> {
    const t = this.txs.get(signature);
    if (!t) return null;
    return { err: t.err, slot: t.slot, confirmed: t.confirmed };
  }
  async getTransaction(signature: string): Promise<FetchedTransaction | null> {
    const t = this.txs.get(signature);
    if (!t || !t.confirmed) return null;
    const v = VersionedTransaction.deserialize(t.raw);
    return { slot: t.slot, err: t.err, message: v.message, signatures: v.signatures.map((s) => bs58.encode(s)) };
  }
}

async function freshDb(): Promise<Db> {
  const h = await openPglite("memory://");
  await applyMigrations(h);
  return h.db;
}

/**
 * Sources for a complete assessment. The transport is the shared synthetic one (tests/server/transport.ts):
 * a second, test-only pool is added so the methodology's two-pool rule is met. mode "live" is set
 * only for this in-memory test database. The status is derived by the pipeline at insertion time.
 */
function completeLiveSources(): PipelineSources {
  const fetchImpl = syntheticCompleteFetch();
  const cg = new CoinGeckoClient({ baseUrl: "https://recorded.invalid/api/v3", apiKey: "t", fetchImpl, sleep: noSleep, useCache: false });
  const jup = { baseUrl: "https://recorded.invalid/swap/v2", apiKey: "", fetchImpl, sleep: noSleep };
  return {
    mode: "live",
    coingecko: cg,
    quote: (a) => getQuoteOnly(jup, a),
    collateral: () => Promise.all(COLLATERAL_MARKETS.map((m) => fetchKaminoReserves({ protocol: m.protocol, marketId: m.marketId, fetchImpl, sleep: noSleep }))),
  };
}

/** Runs the real pipeline. No status is changed after insertion. */
async function seedCompleteAssessment(db: Db) {
  const out = await refreshAsset(db, completeLiveSources(), { mint: SOLANA_MINTS.SOL, runKey: `k-live-${Math.random()}` });
  if (out.kind !== "assessed" || out.status !== "complete") throw new Error("expected a complete live assessment: " + JSON.stringify(out));
  return out;
}

async function seedRecordedAssessment(db: Db) {
  const fetchImpl = fixtureTransport();
  const cg = new CoinGeckoClient({ baseUrl: "https://recorded.invalid/api/v3", apiKey: "t", fetchImpl, sleep: noSleep, useCache: false });
  const jup = { baseUrl: "https://recorded.invalid/swap/v2", apiKey: "", fetchImpl, sleep: noSleep };
  const out = await refreshAsset(db, {
    mode: "recorded",
    coingecko: cg,
    quote: (a) => getQuoteOnly(jup, a),
    collateral: () => Promise.all(COLLATERAL_MARKETS.map((m) => fetchKaminoReserves({ protocol: m.protocol, marketId: m.marketId, fetchImpl, sleep: noSleep }))),
  }, { mint: SOLANA_MINTS.SOL, runKey: `k-rec-${Math.random()}` });
  if (out.kind !== "assessed") throw new Error("recorded seed failed");
  return out;
}

function deps(db: Db, rpc: LedgerRpc, publisher: Keypair, over: Partial<PublishDeps> = {}): PublishDeps {
  return { db: db, rpc, publisher, publishingEnabled: true, explorerBaseUrl: "", sleep: noSleep, pollAttempts: 3, ...over };
}

describe("attestation (ledger logic, not devnet)", () => {
  it("refuses recorded assessments and never sends a transaction", async () => {
    const db = await freshDb();
    const seeded = await seedRecordedAssessment(db);
    const rpc = new LedgerRpc();
    await expect(requestAttestation(deps(db, rpc, Keypair.generate()), seeded.publicId)).rejects.toMatchObject({ code: "ASSESSMENT_NOT_LIVE", httpStatus: 422 });
    expect(rpc.sent).toHaveLength(0);
  });

  it("publishes once, verifies independently, and is idempotent on repeat", async () => {
    const db = await freshDb();
    const seeded = await seedCompleteAssessment(db);
    const [row] = await db.select().from(assessments);
    expect(row?.status).toBe("complete");
    expect(row?.dataMode).toBe("live");
    const rpc = new LedgerRpc();
    const publisher = Keypair.generate();
    const first = await requestAttestation(deps(db, rpc, publisher), seeded.publicId);
    expect(first.state).toBe("ONCHAIN VERIFIED");
    expect(first.checks.every((c) => c.ok)).toBe(true);
    expect(rpc.sent).toHaveLength(1);

    const again = await requestAttestation(deps(db, rpc, publisher), seeded.publicId);
    expect(again.state).toBe("ONCHAIN VERIFIED");
    expect(rpc.sent).toHaveLength(1);
    expect(await db.select().from(attestations)).toHaveLength(1);
  });

  it("the memo on the ledger is the canonical payload for this assessment", async () => {
    const db = await freshDb();
    const seeded = await seedCompleteAssessment(db);
    const [row] = await db.select().from(assessments);
    const rpc = new LedgerRpc();
    const view = await requestAttestation(deps(db, rpc, Keypair.generate()), seeded.publicId);
    expect(view.memoPayload).toBe(buildMemoPayload(seeded.publicId, row!.reportHash));
    const tx = VersionedTransaction.deserialize(rpc.txs.get(rpc.sent[0]!)!.raw);
    const programs = tx.message.staticAccountKeys.map((k) => k.toBase58());
    expect(programs).toContain(MEMO_PROGRAM_CURRENT);
  });

  it("does not resend while the blockhash is still valid and the signature is unseen", async () => {
    const db = await freshDb();
    const seeded = await seedCompleteAssessment(db);
    const rpc = new LedgerRpc();
    rpc.autoConfirm = false;
    const publisher = Keypair.generate();
    const p = deps(db, rpc, publisher, { pollAttempts: 1 });
    const first = await requestAttestation(p, seeded.publicId);
    expect(first.state).toBe("PENDING");
    expect(rpc.sent).toHaveLength(1);

    // Ambiguous timeout on the second attempt: still inside the blockhash window, so no resend.
    const again = await requestAttestation(p, seeded.publicId);
    expect(again.state).toBe("PENDING");
    expect(rpc.sent).toHaveLength(1);
  });

  it("resends only after the blockhash has provably expired", async () => {
    const db = await freshDb();
    const seeded = await seedCompleteAssessment(db);
    const rpc = new LedgerRpc();
    rpc.autoConfirm = false;
    const p = deps(db, rpc, Keypair.generate(), { pollAttempts: 1 });
    await requestAttestation(p, seeded.publicId);
    rpc.height = 2000; // past lastValidBlockHeight
    rpc.autoConfirm = true;
    const view = await requestAttestation(p, seeded.publicId);
    expect(rpc.sent).toHaveLength(2);
    expect(view.state).toBe("ONCHAIN VERIFIED");
  });

  it("records a definitive send rejection as FAILED, then allows a fresh attempt", async () => {
    const db = await freshDb();
    const seeded = await seedCompleteAssessment(db);
    const rpc = new LedgerRpc();
    rpc.sendFailure = new Error("Transaction simulation failed: blockhash not found");
    const p = deps(db, rpc, Keypair.generate());
    const failed = await requestAttestation(p, seeded.publicId);
    expect(failed.state).toBe("FAILED");
    expect(failed.errorCode).toBe("SEND_REJECTED");
    rpc.sendFailure = null;
    const ok = await requestAttestation(p, seeded.publicId);
    expect(ok.state).toBe("ONCHAIN VERIFIED");
    expect(rpc.sent).toHaveLength(1);
  });

  it("binds status into the digest: a status change is detected and the database refuses it", async () => {
    const db = await freshDb();
    const seeded = await seedCompleteAssessment(db);
    const rpc = new LedgerRpc();
    const p = deps(db, rpc, Keypair.generate());
    const published = await requestAttestation(p, seeded.publicId);
    expect(published.state).toBe("ONCHAIN VERIFIED");
    const [row] = await db.select().from(assessments);

    // A status change must alter the digest, so a committed hash can never validate a different status.
    const altered = assessmentDigest({
      publicId: row!.publicId,
      assessedAt: row!.assessedAt.toISOString(),
      classification: { status: "incomplete", dataMode: row!.dataMode, completeness: row!.completeness, collateralStatus: row!.collateralStatus },
      inputs: row!.inputSnapshot,
      results: row!.resultSnapshot,
    });
    expect(altered).not.toBe(row!.reportHash);

    // The production trigger refuses the change itself. Its protection stays active in tests.
    await expect(db.execute(sql`UPDATE assessments SET status = 'incomplete'`)).rejects.toThrow();
    const [still] = await db.select().from(assessments);
    expect(still?.status).toBe("complete");

    // Verification given the altered recomputation fails and is recorded as FAILED.
    const attestation = await findAttestationForAssessment(db, row!.id);
    const result = await verifyOnchain({
      rpc,
      publicId: row!.publicId,
      storedReportHash: row!.reportHash,
      recomputedReportHash: altered,
      attestation: {
        transactionSignature: attestation!.transactionSignature,
        authorityPubkey: attestation!.authorityPubkey,
        memoPayload: attestation!.memoPayload,
        cluster: attestation!.cluster,
      },
    });
    expect(result.verified).toBe(false);
    expect(result.checks.find((c) => c.name === "RECOMPUTED_HASH_MATCHES")?.ok).toBe(false);
    expect(result.checks.find((c) => c.name === "MEMO_MATCHES_RECORD")?.ok).toBe(true);
  });

  it("returns 503 when publishing is disabled and never builds a transaction", async () => {
    const db = await freshDb();
    const seeded = await seedCompleteAssessment(db);
    const rpc = new LedgerRpc();
    await expect(requestAttestation(deps(db, rpc, Keypair.generate(), { publishingEnabled: false }), seeded.publicId))
      .rejects.toBeInstanceOf(AttestationRequestError);
    expect(rpc.sent).toHaveLength(0);
    const view = await getAttestationView(db, seeded.publicId);
    expect(view?.state).toBe("NOT_PUBLISHED");
  });

  it("the database accepts one attestation row per assessment", async () => {
    const db = await freshDb();
    const seeded = await seedCompleteAssessment(db);
    const rpc = new LedgerRpc();
    await Promise.all([
      requestAttestation(deps(db, rpc, Keypair.generate()), seeded.publicId),
      requestAttestation(deps(db, rpc, Keypair.generate()), seeded.publicId),
    ]);
    expect(await db.select().from(attestations)).toHaveLength(1);
  });
});
