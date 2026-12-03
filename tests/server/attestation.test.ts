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
import { requestAttestation, verifyAndRecord, getAttestationView, AttestationRequestError, type PublishDeps } from "@/server/attestation/service";
import { MEMO_PROGRAM_CURRENT } from "@/server/attestation/constants";
import type { SignatureStatus, SolanaRpc, FetchedTransaction } from "@/server/attestation/rpc";
import { SOLANA_MINTS } from "@/domain/methodology";
import { fixtureTransport, noSleep } from "./transport";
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

function fixtureSources(mode: "live" | "recorded"): PipelineSources {
  const fetchImpl = fixtureTransport();
  const cg = new CoinGeckoClient({ baseUrl: "https://recorded.invalid/api/v3", apiKey: "t", fetchImpl, sleep: noSleep, useCache: false });
  const jup = { baseUrl: "https://recorded.invalid/swap/v2", apiKey: "", fetchImpl, sleep: noSleep };
  return {
    mode,
    coingecko: cg,
    quote: (a) => getQuoteOnly(jup, a),
    collateral: () => Promise.all(COLLATERAL_MARKETS.map((m) => fetchKaminoReserves({ protocol: m.protocol, marketId: m.marketId, fetchImpl, sleep: noSleep }))),
  };
}

/**
 * Runs the real pipeline. For "live", the recorded SOL snapshot yields MEDIUM (one pool passes the
 * policy, which needs two), so status is "incomplete". The publishing state machine needs a
 * complete assessment, so the test promotes the status column. status is NOT part of the
 * report digest, and the digest checks still run against the real stored snapshot. This is a
 * test-only manipulation; it does not show that the recorded snapshot is complete.
 */
async function seedAssessment(db: Db, mode: "live" | "recorded", promoteToComplete = mode === "live") {
  const out = await refreshAsset(db, fixtureSources(mode), { mint: SOLANA_MINTS.SOL, runKey: `k-${mode}-${Math.random()}` });
  if (out.kind !== "assessed") throw new Error("seed failed: " + JSON.stringify(out));
  if (promoteToComplete) {
    await db.execute(sql`ALTER TABLE assessments DISABLE TRIGGER assessments_immutable`);
    await db.execute(sql`UPDATE assessments SET status = 'complete' WHERE public_id = ${out.publicId}`);
    await db.execute(sql`ALTER TABLE assessments ENABLE TRIGGER assessments_immutable`);
  }
  return out;
}

function deps(db: Db, rpc: LedgerRpc, publisher: Keypair, over: Partial<PublishDeps> = {}): PublishDeps {
  return { db: db, rpc, publisher, publishingEnabled: true, explorerBaseUrl: "", sleep: noSleep, pollAttempts: 3, ...over };
}

describe("attestation (ledger logic, not devnet)", () => {
  it("refuses recorded assessments and never sends a transaction", async () => {
    const db = await freshDb();
    const seeded = await seedAssessment(db, "recorded", false);
    const rpc = new LedgerRpc();
    await expect(requestAttestation(deps(db, rpc, Keypair.generate()), seeded.publicId)).rejects.toMatchObject({ code: "ASSESSMENT_NOT_LIVE", httpStatus: 422 });
    expect(rpc.sent).toHaveLength(0);
  });

  it("publishes once, verifies independently, and is idempotent on repeat", async () => {
    const db = await freshDb();
    const seeded = await seedAssessment(db, "live");
    const [row] = await db.select().from(assessments);
    expect(row?.status).toBe("complete");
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
    const seeded = await seedAssessment(db, "live");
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
    const seeded = await seedAssessment(db, "live");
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
    const seeded = await seedAssessment(db, "live");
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
    const seeded = await seedAssessment(db, "live");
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

  it("fails verification when the stored report is altered after publishing", async () => {
    const db = await freshDb();
    const seeded = await seedAssessment(db, "live");
    const rpc = new LedgerRpc();
    const p = deps(db, rpc, Keypair.generate());
    await requestAttestation(p, seeded.publicId);
    // The trigger blocks this; disable it for the test so the verifier's own check is exercised.
    await db.execute(sql`ALTER TABLE assessments DISABLE TRIGGER assessments_immutable`);
    await db.execute(sql`UPDATE assessments SET result_snapshot = jsonb_set(result_snapshot, '{tampered}', 'true')`);
    await db.execute(sql`ALTER TABLE assessments ENABLE TRIGGER assessments_immutable`);
    const view = await verifyAndRecord(p, seeded.publicId);
    expect(view.state).toBe("FAILED");
    const failing = view.checks.find((c) => c.name === "RECOMPUTED_HASH_MATCHES");
    expect(failing?.ok).toBe(false);
    // A tampered report must never be published again, and a failed verification must not be
    // re-published for the same assessment.
    await expect(requestAttestation(p, seeded.publicId)).rejects.toMatchObject({ code: "INTEGRITY_FAILED" });
    expect(rpc.sent).toHaveLength(1);
  });

  it("returns 503 when publishing is disabled and never builds a transaction", async () => {
    const db = await freshDb();
    const seeded = await seedAssessment(db, "live");
    const rpc = new LedgerRpc();
    await expect(requestAttestation(deps(db, rpc, Keypair.generate(), { publishingEnabled: false }), seeded.publicId))
      .rejects.toBeInstanceOf(AttestationRequestError);
    expect(rpc.sent).toHaveLength(0);
    const view = await getAttestationView(db, seeded.publicId);
    expect(view?.state).toBe("NOT_PUBLISHED");
  });

  it("the database accepts one attestation row per assessment", async () => {
    const db = await freshDb();
    const seeded = await seedAssessment(db, "live");
    const rpc = new LedgerRpc();
    await Promise.all([
      requestAttestation(deps(db, rpc, Keypair.generate()), seeded.publicId),
      requestAttestation(deps(db, rpc, Keypair.generate()), seeded.publicId),
    ]);
    expect(await db.select().from(attestations)).toHaveLength(1);
  });
});
