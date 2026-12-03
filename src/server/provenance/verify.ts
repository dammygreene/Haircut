import bs58 from "bs58";
import nacl from "tweetnacl";
import { sha256Hex, signedPayload, type EvidenceRecord, type SignedEvidenceFields } from "./collector";

/**
 * Independent checks on one evidence record. These use only the record and the trusted keys.
 * They never consult the assessment's dataMode or any other label.
 */
export type EvidenceCheck =
  | { ok: true }
  | { ok: false; code: "BODY_DIGEST_MISMATCH" | "UNTRUSTED_KEY" | "SIGNATURE_INVALID" | "MALFORMED_EVIDENCE"; detail: string };

export function verifyEvidenceRecord(rec: EvidenceRecord, trustedPublicKeys: readonly Uint8Array[]): EvidenceCheck {
  if (sha256Hex(rec.body) !== rec.bodySha256) {
    return { ok: false, code: "BODY_DIGEST_MISMATCH", detail: "Stored body does not match the digest recorded at capture." };
  }
  let keyBytes: Uint8Array;
  let sigBytes: Uint8Array;
  try {
    keyBytes = bs58.decode(rec.signingKey);
    sigBytes = bs58.decode(rec.signature);
  } catch {
    return { ok: false, code: "MALFORMED_EVIDENCE", detail: "Signature or signing key is not valid base58." };
  }
  if (keyBytes.length !== 32 || sigBytes.length !== 64) {
    return { ok: false, code: "MALFORMED_EVIDENCE", detail: "Signature or signing key has the wrong length." };
  }
  const trusted = trustedPublicKeys.some((k) => Buffer.from(k).equals(Buffer.from(keyBytes)));
  if (!trusted) return { ok: false, code: "UNTRUSTED_KEY", detail: "Evidence was signed by a key that this policy does not trust." };

  const fields: SignedEvidenceFields = {
    sequence: rec.sequence,
    provider: rec.provider,
    host: rec.host,
    endpoint: rec.endpoint,
    requestFingerprint: rec.requestFingerprint,
    httpStatus: rec.httpStatus,
    bodySha256: rec.bodySha256,
    fetchedAt: rec.fetchedAt,
    environment: rec.environment,
    ingestionSource: rec.ingestionSource,
    signingKey: rec.signingKey,
  };
  const ok = nacl.sign.detached.verify(new TextEncoder().encode(signedPayload(fields)), sigBytes, keyBytes);
  return ok ? { ok: true } : { ok: false, code: "SIGNATURE_INVALID", detail: "Evidence signature does not verify." };
}
