import "server-only";
import bs58 from "bs58";
import { Transaction, TransactionInstruction, PublicKey, type Keypair, type VersionedMessage } from "@solana/web3.js";
import nacl from "tweetnacl";
import { and, eq, sql } from "drizzle-orm";
import type { Db } from "@/server/db/client";
import { assessments, attestations } from "@/server/db/schema";
import { findAssessmentByPublicId, findAttestationForAssessment, findEvidenceForAssessment } from "@/server/db/repo";
import { assets } from "@/server/db/schema";
import { evaluateProvenance } from "@/server/provenance/gate";
import type { ProvenancePolicy } from "@/server/provenance/policy";
import { staticAccountKeys, type SolanaRpc } from "@/server/attestation/rpc";
import { CONFIRM_POLL_ATTEMPTS, CONFIRM_POLL_INTERVAL_MS, MEMO_PROGRAMS_FOR_VERIFICATION, MEMO_PROGRAM_CURRENT } from "@/server/attestation/constants";
import { buildMemoPayload, parseMemoPayload } from "@/domain/canonical";
import { assessmentDigest } from "@/domain/report";

/**
 * Attestation state machine (10_SOLANA_ATTESTATIONS.md). Rules that matter for safety:
 *  - One attestation row per assessment. Repeating a request returns the existing state.
 *  - The signature is stored BEFORE the transaction is sent, so a crash cannot lose it.
 *  - A new transaction is built only when the previous one is known to have failed, or its
 *    blockhash has expired (so it can never land). A transient timeout never causes a resend.
 *  - Only complete, live assessments are published. Recorded data is never attested.
 *  - "Verified" means every check in verifyOnchain passed, including an independent signature
 *    check and a recomputed report digest. A submitted transaction is not verified.
 */

export type AttestationState = "NOT_PUBLISHED" | "PENDING" | "ONCHAIN VERIFIED" | "FAILED";

export interface VerificationCheck {
  name: string;
  ok: boolean;
  detail: string;
}

export interface VerificationResult {
  verified: boolean;
  reason: string | null;
  checks: VerificationCheck[];
}

export interface AttestationView {
  state: AttestationState;
  cluster: string | null;
  authorityPubkey: string | null;
  memoPayload: string | null;
  reportHash: string | null;
  transactionSignature: string | null;
  slot: number | null;
  submittedAt: string | null;
  confirmedAt: string | null;
  verificationCheckedAt: string | null;
  errorCode: string | null;
  checks: VerificationCheck[];
}

export class AttestationRequestError extends Error {
  readonly httpStatus: number;
  readonly code: string;
  constructor(httpStatus: number, code: string, message: string) {
    super(message);
    this.name = "AttestationRequestError";
    this.httpStatus = httpStatus;
    this.code = code;
  }
}

export interface PublishDeps {
  /** Trusted provenance policy. Built from runtime configuration, never from the assessment. */
  policy: ProvenancePolicy;
  db: Db;
  rpc: SolanaRpc;
  publisher: Keypair;
  publishingEnabled: boolean;
  explorerBaseUrl: string;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
  pollAttempts?: number;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const CLAIM_STALE_MS = 60_000;

function toView(row: typeof attestations.$inferSelect | null, checks: VerificationCheck[] = []): AttestationView {
  if (!row) {
    return {
      state: "NOT_PUBLISHED", cluster: null, authorityPubkey: null, memoPayload: null, reportHash: null, transactionSignature: null,
      slot: null, submittedAt: null, confirmedAt: null, verificationCheckedAt: null, errorCode: null, checks,
    };
  }
  const state: AttestationState =
    row.status === "verified" ? "ONCHAIN VERIFIED" : row.status === "failed" ? "FAILED" : "PENDING";
  return {
    state,
    cluster: row.cluster,
    authorityPubkey: row.authorityPubkey,
    memoPayload: row.memoPayload,
    reportHash: row.reportHash,
    transactionSignature: row.transactionSignature,
    slot: row.slot,
    submittedAt: row.submittedAt?.toISOString() ?? null,
    confirmedAt: row.confirmedAt?.toISOString() ?? null,
    verificationCheckedAt: row.verificationCheckedAt?.toISOString() ?? null,
    errorCode: row.errorCode,
    checks: checks.length > 0 ? checks : ((row.verificationDetail as VerificationCheck[] | null) ?? []),
  };
}

/** Pure verification of a transaction against the stored assessment. Used by publish and by /verify. */
export async function verifyOnchain(args: {
  rpc: SolanaRpc;
  publicId: string;
  storedReportHash: string;
  recomputedReportHash: string;
  attestation: { transactionSignature: string | null; authorityPubkey: string; memoPayload: string; cluster: string };
}): Promise<VerificationResult> {
  const checks: VerificationCheck[] = [];
  const add = (name: string, ok: boolean, detail: string) => checks.push({ name, ok, detail });
  const finish = (): VerificationResult => {
    const failed = checks.find((c) => !c.ok);
    return { verified: !failed, reason: failed ? failed.detail : null, checks };
  };

  const sig = args.attestation.transactionSignature;
  if (!sig) {
    add("TRANSACTION_RECORDED", false, "No transaction signature is recorded for this attestation.");
    return finish();
  }
  add("TRANSACTION_RECORDED", true, `Signature ${sig}.`);

  add("CLUSTER_MATCHES", args.rpc.cluster === args.attestation.cluster, args.rpc.cluster === args.attestation.cluster
    ? `Checked on ${args.rpc.cluster}.`
    : `Attestation was made on ${args.attestation.cluster}, but this check ran on ${args.rpc.cluster}.`);

  const fetched = await args.rpc.getTransaction(sig);
  if (!fetched) {
    add("TRANSACTION_FOUND", false, "Transaction not found at the confirmed commitment level.");
    return finish();
  }
  add("TRANSACTION_FOUND", true, `Found in slot ${fetched.slot}.`);
  add("TRANSACTION_SUCCEEDED", fetched.err === null, fetched.err === null ? "Transaction succeeded." : "Transaction failed on chain.");
  if (fetched.err !== null) return finish();

  // Independent signature check: the first signature must be an Ed25519 signature over the
  // serialized message by the first static account key (the fee payer).
  const signatureOk = verifyFeePayerSignature(fetched.message, fetched.signatures);
  add("SIGNATURE_VALID", signatureOk, signatureOk ? "The fee payer signature verifies against the transaction message." : "The transaction signature does not verify.");

  const keys = staticAccountKeys(fetched.message);
  const signer = keys[0];
  add("SIGNED_BY_AUTHORITY", signer === args.attestation.authorityPubkey,
    signer === args.attestation.authorityPubkey ? "Signed by the HAIRCUT publisher key." : "Signer does not match the recorded HAIRCUT publisher key.");

  // Exactly one memo instruction, from an accepted Memo program.
  const compiled = fetched.message.compiledInstructions;
  const memoIxs = compiled.filter((ix) => {
    const program = keys[ix.programIdIndex];
    return program !== undefined && (program === MEMO_PROGRAM_CURRENT || MEMO_PROGRAMS_FOR_VERIFICATION.includes(program));
  });
  add("ONE_MEMO_INSTRUCTION", memoIxs.length === 1, memoIxs.length === 1 ? "Exactly one memo instruction." : `Expected one memo instruction, found ${memoIxs.length}.`);
  const memoIx = memoIxs[0];
  const memoText = memoIx ? new TextDecoder().decode(memoIx.data) : "";
  const parsed = parseMemoPayload(memoText);
  add("MEMO_FORMAT", parsed !== null, parsed !== null ? "Memo matches HAIRCUT|v1|<id>|<sha256>." : "Memo does not match the HAIRCUT memo format.");
  add("MEMO_MATCHES_RECORD", memoText === args.attestation.memoPayload, memoText === args.attestation.memoPayload
    ? "On-chain memo equals the recorded memo."
    : "On-chain memo differs from the recorded memo.");
  add("ASSESSMENT_ID_MATCHES", parsed?.shortId === args.publicId, parsed?.shortId === args.publicId
    ? "Assessment ID in the memo matches."
    : "Assessment ID in the memo does not match this assessment.");
  add("MEMO_HASH_MATCHES_STORED", parsed?.digest === args.storedReportHash, parsed?.digest === args.storedReportHash
    ? "Memo digest equals the stored report hash."
    : "Memo digest differs from the stored report hash.");
  add("RECOMPUTED_HASH_MATCHES", args.recomputedReportHash === args.storedReportHash, args.recomputedReportHash === args.storedReportHash
    ? "The stored report still hashes to the committed digest."
    : "The stored report no longer hashes to the committed digest.");
  return finish();
}

/** Digest recomputed from the stored row alone: snapshots and every bound status column. */
export function recomputeDigest(a: typeof assessments.$inferSelect): string {
  return assessmentDigest({
    publicId: a.publicId,
    assessedAt: a.assessedAt.toISOString(),
    classification: {
      status: a.status,
      dataMode: a.dataMode,
      completeness: a.completeness,
      collateralStatus: a.collateralStatus,
    },
    inputs: a.inputSnapshot,
    results: a.resultSnapshot,
  });
}

/** Reads the assessment and the attestation and returns the current view. Verification is not re-run. */
export async function getAttestationView(db: Db, publicId: string): Promise<AttestationView | null> {
  const a = await findAssessmentByPublicId(db, publicId);
  if (!a) return null;
  return toView(await findAttestationForAssessment(db, a.id));
}

/** Runs the on-chain verification and records the outcome. Idempotent. */
export async function verifyAndRecord(deps: PublishDeps, publicId: string): Promise<AttestationView> {
  const now = deps.now ?? (() => new Date());
  const a = await findAssessmentByPublicId(deps.db, publicId);
  if (!a) throw new AttestationRequestError(404, "NOT_FOUND", "No assessment matches this ID.");
  const row = await findAttestationForAssessment(deps.db, a.id);
  if (!row) return toView(null);

  const recomputed = recomputeDigest(a);
  const result = await verifyOnchain({
    rpc: deps.rpc,
    publicId: a.publicId,
    storedReportHash: a.reportHash,
    recomputedReportHash: recomputed,
    attestation: {
      transactionSignature: row.transactionSignature,
      authorityPubkey: row.authorityPubkey,
      memoPayload: row.memoPayload,
      cluster: row.cluster,
    },
  });
  const t = now();
  if (result.verified) {
    await deps.db.update(attestations).set({
      status: "verified", verificationCheckedAt: t, verificationDetail: result.checks, errorCode: null, updatedAt: t,
    }).where(eq(attestations.id, row.id));
  } else {
    // A failed check on a confirmed transaction is a verification failure, not a transient state.
    await deps.db.update(attestations).set({
      status: "failed", verificationCheckedAt: t, verificationDetail: result.checks,
      errorCode: "VERIFICATION_FAILED", updatedAt: t,
    }).where(eq(attestations.id, row.id));
  }
  return getAttestationView(deps.db, publicId).then((v) => v ?? toView(null));
}

async function markFailed(db: Db, id: string, code: string, now: Date) {
  await db.update(attestations).set({ status: "failed", errorCode: code, updatedAt: now }).where(eq(attestations.id, id));
}

/**
 * Requests an attestation for a complete, live assessment. Returns the current state. Safe to call
 * repeatedly: concurrent or repeated calls converge on one transaction.
 */
export async function requestAttestation(deps: PublishDeps, publicId: string): Promise<AttestationView> {
  const now = deps.now ?? (() => new Date());
  const sleep = deps.sleep ?? defaultSleep;
  const a = await findAssessmentByPublicId(deps.db, publicId);
  if (!a) throw new AttestationRequestError(404, "NOT_FOUND", "No assessment matches this ID.");
  if (a.status !== "complete") {
    throw new AttestationRequestError(422, "ASSESSMENT_NOT_COMPLETE", "Only complete assessments can be attested. This one is incomplete.");
  }
  const recomputed = recomputeDigest(a);
  if (recomputed !== a.reportHash) {
    throw new AttestationRequestError(500, "INTEGRITY_FAILED", "The stored report no longer matches its digest. Nothing was published.");
  }

  // Provenance gate. Decided from the stored evidence and the trusted policy, before any row is
  // claimed, signed or sent. Every failure is reported, so a refusal can be explained.
  const [asset] = await deps.db.select({ mint: assets.mintAddress }).from(assets).where(eq(assets.id, a.assetId)).limit(1);
  if (!asset) throw new AttestationRequestError(500, "INTERNAL", "The assessed asset is missing.");
  const failures = evaluateProvenance({
    assessment: {
      publicId: a.publicId,
      mint: asset.mint,
      assessedAt: a.assessedAt,
      status: a.status,
      completeness: a.completeness,
      dataMode: a.dataMode,
      referencePriceUsd: a.referencePriceUsd ?? "",
      inputSnapshot: a.inputSnapshot,
      resultSnapshot: a.resultSnapshot,
    },
    evidence: await findEvidenceForAssessment(deps.db, a.id),
    policy: deps.policy,
    now: now(),
  });
  if (failures.length > 0) {
    throw new AttestationRequestError(
      422,
      "PROVENANCE_REJECTED",
      `Provenance check failed; nothing was published (${[...new Set(failures.map((f) => f.code))].join(", ")}).`,
    );
  }

  // Claim the attestation row. Insert-if-absent is atomic, so concurrent requests see one row.
  let row = await findAttestationForAssessment(deps.db, a.id);
  let createdHere = false;
  if (!row && !deps.publishingEnabled) {
    // Nothing is published and nothing should be recorded as pending.
    throw new AttestationRequestError(503, "PUBLISHING_DISABLED", "Attestation publishing is disabled in this environment.");
  }
  if (!row) {
    const inserted = await deps.db.insert(attestations).values({
      assessmentId: a.id,
      cluster: deps.rpc.cluster,
      authorityPubkey: deps.publisher.publicKey.toBase58(),
      memoPayload: buildMemoPayload(a.publicId, a.reportHash),
      reportHash: a.reportHash,
      status: "pending",
      createdAt: now(),
      updatedAt: now(),
    }).onConflictDoNothing().returning({ id: attestations.id });
    createdHere = inserted.length === 1;
    row = await findAttestationForAssessment(deps.db, a.id);
  }
  if (!row) throw new AttestationRequestError(500, "INTERNAL", "Attestation row could not be created.");

  if (row.status === "verified") return toView(row);
  // A confirmed transaction that failed verification is a published attestation with a defect.
  // Publishing a second one for the same assessment would be a duplicate, so stop here.
  if (row.status === "failed" && row.errorCode === "VERIFICATION_FAILED") return toView(row);
  if (row.status === "confirmed") return verifyAndRecord(deps, publicId);

  if (row.status === "pending" && row.transactionSignature) {
    const st = await deps.rpc.getSignatureStatus(row.transactionSignature);
    if (st && st.err !== null) {
      await markFailed(deps.db, row.id, "TX_FAILED", now());
      row = (await findAttestationForAssessment(deps.db, a.id))!;
    } else if (st && st.confirmed) {
      return finishConfirmed(deps, a.id, row.id, st.slot, now);
    } else if (st) {
      return toView(row);
    } else {
      const height = await deps.rpc.getBlockHeight();
      if (row.lastValidBlockHeight !== null && height <= row.lastValidBlockHeight) {
        // Not seen yet, but still within the blockhash window: it may still land. Do not resend.
        return toView(row);
      }
      await markFailed(deps.db, row.id, "BLOCKHASH_EXPIRED", now());
      row = (await findAttestationForAssessment(deps.db, a.id))!;
    }
  }

  if (row.status === "pending" && !row.transactionSignature) {
    // Another request may be between claim and send. Respect a recent claim.
    // A row this request just created is ours to send. Otherwise, a recent claim belongs to another request.
    const age = now().getTime() - new Date(row.updatedAt).getTime();
    if (!createdHere && age < CLAIM_STALE_MS) return toView(row);
  }

  if (!deps.publishingEnabled) {
    throw new AttestationRequestError(503, "PUBLISHING_DISABLED", "Attestation publishing is disabled in this environment.");
  }

  // Take the attempt. The conditional update succeeds for exactly one caller.
  const claimed = await deps.db
    .update(attestations)
    .set({
      status: "pending",
      transactionSignature: null,
      lastValidBlockHeight: null,
      slot: null,
      errorCode: null,
      submittedAt: null,
      confirmedAt: null,
      updatedAt: now(),
    })
    .where(and(eq(attestations.id, row.id), eq(attestations.status, row.status), sql`${attestations.transactionSignature} is not distinct from ${row.transactionSignature}`))
    .returning({ id: attestations.id });
  if (claimed.length === 0) {
    return toView(await findAttestationForAssessment(deps.db, a.id));
  }

  // Build, sign, and persist the signature before sending.
  const { blockhash, lastValidBlockHeight } = await deps.rpc.getLatestBlockhash();
  const memo = buildMemoPayload(a.publicId, a.reportHash);
  const tx = new Transaction({ feePayer: deps.publisher.publicKey, blockhash, lastValidBlockHeight });
  tx.add(
    new TransactionInstruction({
      keys: [],
      programId: new PublicKey(MEMO_PROGRAM_CURRENT),
      data: Buffer.from(memo, "utf8"),
    }),
  );
  tx.sign(deps.publisher);
  const raw = tx.serialize();
  const signature = bs58.encode(tx.signature!);

  await deps.db.update(attestations).set({
    transactionSignature: signature,
    lastValidBlockHeight,
    memoPayload: memo,
    cluster: deps.rpc.cluster,
    authorityPubkey: deps.publisher.publicKey.toBase58(),
    submittedAt: now(),
    updatedAt: now(),
  }).where(eq(attestations.id, row.id));

  try {
    await deps.rpc.sendRawTransaction(raw);
  } catch (err) {
    // A rejection before the network accepted the transaction is definitive. Anything else is
    // ambiguous: keep the signature and let the status check decide.
    if (isDefinitiveSendRejection(err)) {
      await markFailed(deps.db, row.id, "SEND_REJECTED", now());
      return toView(await findAttestationForAssessment(deps.db, a.id));
    }
    return toView(await findAttestationForAssessment(deps.db, a.id));
  }

  const attempts = deps.pollAttempts ?? CONFIRM_POLL_ATTEMPTS;
  for (let i = 0; i < attempts; i += 1) {
    const st = await deps.rpc.getSignatureStatus(signature);
    if (st && st.err !== null) {
      await markFailed(deps.db, row.id, "TX_FAILED", now());
      return toView(await findAttestationForAssessment(deps.db, a.id));
    }
    if (st && st.confirmed) {
      return finishConfirmed(deps, a.id, row.id, st.slot, now);
    }
    if (!st && (await deps.rpc.getBlockHeight()) > lastValidBlockHeight) {
      await markFailed(deps.db, row.id, "BLOCKHASH_EXPIRED", now());
      return toView(await findAttestationForAssessment(deps.db, a.id));
    }
    await sleep(CONFIRM_POLL_INTERVAL_MS);
  }
  // Still pending. The next request resumes from the stored signature.
  return toView(await findAttestationForAssessment(deps.db, a.id));
}

async function finishConfirmed(deps: PublishDeps, assessmentId: string, rowId: string, slot: number, now: () => Date): Promise<AttestationView> {
  await deps.db.update(attestations).set({ status: "confirmed", slot, confirmedAt: now(), updatedAt: now() }).where(eq(attestations.id, rowId));
  await verifyAndRecord(deps, (await deps.db.select({ publicId: assessments.publicId }).from(assessments).where(eq(assessments.id, assessmentId)).limit(1))[0]!.publicId);
  return toView(await findAttestationForAssessment(deps.db, assessmentId));
}

function isDefinitiveSendRejection(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : "";
  return /simulation failed|blockhash not found|insufficient funds|custom program error|Transaction signature verification failure/i.test(msg);
}

function verifyFeePayerSignature(message: VersionedMessage, signatures: string[]): boolean {
  const first = signatures[0];
  const payer = staticAccountKeys(message)[0];
  if (!first || !payer) return false;
  try {
    return nacl.sign.detached.verify(message.serialize(), bs58.decode(first), bs58.decode(payer));
  } catch {
    return false;
  }
}
