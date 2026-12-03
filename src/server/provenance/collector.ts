import "server-only";
import { createHash } from "node:crypto";
import { Keypair } from "@solana/web3.js";
import bs58 from "bs58";
import nacl from "tweetnacl";
import { canonicalJson } from "@/domain/canonical";
import type { RawProviderResponse } from "@/server/providers/http";

/**
 * Provider evidence. Every HTTP response that the pipeline uses is captured here as received,
 * then signed with the ingestion key. The ingestion source says how the bytes were obtained:
 *  - live-http:       fetched over the network from a production provider host.
 *  - recorded-fixture: replayed from tests/fixtures. Never publishable.
 *  - test-transport:  an injected test transport. Never publishable outside test policy.
 * The source is fixed by the code that builds the collector. Data cannot change it.
 */

export const INGESTION_SOURCES = ["live-http", "recorded-fixture", "test-transport"] as const;
export type IngestionSource = (typeof INGESTION_SOURCES)[number];

export const EVIDENCE_SCHEMA = "haircut.provider-evidence.v1";

export interface EvidenceRecord {
  sequence: number;
  provider: string;
  host: string;
  endpoint: string;
  requestFingerprint: string;
  httpStatus: number;
  bodySha256: string;
  body: string;
  fetchedAt: string;
  environment: string;
  ingestionSource: IngestionSource;
  signingKey: string;
  signature: string;
}

/** The signed fields. `body` is covered through `bodySha256`, so the signature stays small. */
export type SignedEvidenceFields = Omit<EvidenceRecord, "body" | "signature">;

const SECRET_PARAMS = /(api[_-]?key|token|secret|signature)$|^key$/i;

export function sha256Hex(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/** Strips credential-like query parameters so no secret can enter the evidence record. */
export function redactUrl(url: string): URL {
  const u = new URL(url);
  for (const key of [...u.searchParams.keys()]) {
    if (SECRET_PARAMS.test(key)) u.searchParams.set(key, "[redacted]");
  }
  return u;
}

/** Summary of one evidence record, as it appears inside the digest-bound inputs. */
export interface EvidenceSummary {
  sequence: number;
  provider: string;
  host: string;
  endpoint: string;
  requestFingerprint: string;
  httpStatus: number;
  bodySha256: string;
  fetchedAt: string;
  environment: string;
  ingestionSource: string;
  signingKey: string;
  signature: string;
}

/** Everything about a record except its body. The body is bound through bodySha256. */
export function summarize(r: EvidenceRecord): EvidenceSummary {
  return {
    sequence: r.sequence,
    provider: r.provider,
    host: r.host,
    endpoint: r.endpoint,
    requestFingerprint: r.requestFingerprint,
    httpStatus: r.httpStatus,
    bodySha256: r.bodySha256,
    fetchedAt: r.fetchedAt,
    environment: r.environment,
    ingestionSource: r.ingestionSource,
    signingKey: r.signingKey,
    signature: r.signature,
  };
}

export function signedPayload(f: SignedEvidenceFields): string {
  return canonicalJson({
    schema: EVIDENCE_SCHEMA,
    sequence: f.sequence,
    provider: f.provider,
    host: f.host,
    endpoint: f.endpoint,
    requestFingerprint: f.requestFingerprint,
    httpStatus: f.httpStatus,
    bodySha256: f.bodySha256,
    fetchedAt: f.fetchedAt,
    environment: f.environment,
    ingestionSource: f.ingestionSource,
    signingKey: f.signingKey,
  });
}

export function signEvidence(fields: SignedEvidenceFields, signer: Keypair): string {
  const sig = nacl.sign.detached(new TextEncoder().encode(signedPayload(fields)), signer.secretKey);
  return bs58.encode(sig);
}

export class EvidenceCollector {
  readonly ingestionSource: IngestionSource;
  readonly environment: string;
  private readonly signer: Keypair;
  private records: EvidenceRecord[] = [];
  private claimed = false;

  constructor(opts: { ingestionSource: IngestionSource; environment: string; signer: Keypair }) {
    if (!INGESTION_SOURCES.includes(opts.ingestionSource)) throw new Error("Unknown ingestion source.");
    if (!opts.environment.trim()) throw new Error("Evidence environment must be named.");
    this.ingestionSource = opts.ingestionSource;
    this.environment = opts.environment;
    this.signer = opts.signer;
  }

  /** Pass to a provider client's `capture` option. Records and signs the response unchanged. */
  readonly capture = (raw: RawProviderResponse): void => {
    const url = redactUrl(raw.url);
    const sequence = this.records.length + 1;
    const fields: SignedEvidenceFields = {
      sequence,
      provider: raw.provider,
      host: url.host,
      endpoint: url.pathname,
      requestFingerprint: sha256Hex(`GET ${url.toString()}`),
      httpStatus: raw.status,
      bodySha256: sha256Hex(raw.rawBody),
      fetchedAt: raw.fetchedAt,
      environment: this.environment,
      ingestionSource: this.ingestionSource,
      signingKey: bs58.encode(this.signer.publicKey.toBytes()),
    };
    this.records.push({ ...fields, body: raw.rawBody, signature: signEvidence(fields, this.signer) });
  };

  /** A collector serves exactly one refresh run. A second claim throws, so evidence cannot mix runs. */
  claim(): void {
    if (this.claimed) throw new Error("Evidence collector already used by a refresh run.");
    this.claimed = true;
  }

  /** Returns the records captured so far and clears the buffer. */
  drain(): EvidenceRecord[] {
    const out = this.records;
    this.records = [];
    return out;
  }
}
