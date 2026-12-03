import { createHash } from "node:crypto";
import { CANONICALIZATION_VERSION, METHODOLOGY_VERSION } from "./methodology";

/**
 * Report canonicalisation (10_SOLANA_ATTESTATIONS.md section 3).
 *
 * - Object keys are sorted recursively, so key order never changes the digest.
 * - Strings are NFC-normalised and encoded as UTF-8.
 * - Numbers must be safe integers. Fractional numbers are rejected, because every decimal in
 *   HAIRCUT is carried as a decimal string.
 * - undefined members are dropped. null is kept.
 * - Timestamps are normalised to ISO-8601 UTC with millisecond precision.
 *
 * Changing these rules changes CANONICALIZATION_VERSION.
 */

export class CanonicalizationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CanonicalizationError";
  }
}

export function normaliseTimestamp(value: string): string {
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) {
    throw new CanonicalizationError(`Timestamp is not parseable: ${value}`);
  }
  return new Date(ms).toISOString();
}

function sortValue(value: unknown, path: string): unknown {
  if (value === null) return null;
  if (typeof value === "string") return value.normalize("NFC");
  if (typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) {
      throw new CanonicalizationError(`Non-integer number at ${path}. Use decimal strings for fractional values.`);
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item, i) => sortValue(item, `${path}[${i}]`));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const member = (value as Record<string, unknown>)[key];
      if (member === undefined) continue;
      out[key.normalize("NFC")] = sortValue(member, `${path}.${key}`);
    }
    return out;
  }
  throw new CanonicalizationError(`Unsupported value type at ${path}: ${typeof value}`);
}

/** Deterministic JSON text for a report object. */
export function canonicalJson(report: unknown): string {
  return JSON.stringify(sortValue(report, "$"));
}

export function sha256Hex(text: string): string {
  return createHash("sha256").update(Buffer.from(text, "utf8")).digest("hex");
}

/**
 * Security-relevant status fields. They are stored in columns, so they are bound into the digest
 * as well. Otherwise a change to any of them would leave the committed hash valid.
 */
export interface AssessmentClassification {
  status: string;
  dataMode: string;
  completeness: string;
  collateralStatus: string;
}

export interface ReportEnvelopeInput {
  /** Public short identifier of the assessment, bound into the digest. */
  assessmentShortId: string;
  assessedAt: string;
  asset: { network: string; mint: string; symbol: string; name: string };
  assessment: AssessmentClassification;
  inputs: unknown;
  results: unknown;
}

/** The exact object whose canonical JSON is hashed. Nothing UI-only, nothing volatile. */
export function buildReportObject(envelope: ReportEnvelopeInput): Record<string, unknown> {
  return {
    schema: "haircut.assessment-report",
    canonicalizationVersion: CANONICALIZATION_VERSION,
    methodologyVersion: METHODOLOGY_VERSION,
    assessmentShortId: envelope.assessmentShortId,
    assessedAt: normaliseTimestamp(envelope.assessedAt),
    asset: envelope.asset,
    assessment: envelope.assessment,
    inputs: envelope.inputs,
    results: envelope.results,
  };
}

export function computeReportDigest(report: Record<string, unknown>): string {
  return sha256Hex(canonicalJson(report));
}

export const MEMO_PREFIX = "HAIRCUT";
export const MEMO_FORMAT_VERSION = "v1";

/** Compact memo text: HAIRCUT|v1|<assessmentShortId>|<sha256Hex>. */
export function buildMemoPayload(shortId: string, digest: string): string {
  if (!/^[A-Z0-9]{10}$/.test(shortId)) throw new CanonicalizationError("Short ID must be 10 uppercase letters or digits.");
  if (!/^[0-9a-f]{64}$/.test(digest)) throw new CanonicalizationError("Digest must be lowercase SHA-256 hex.");
  return `${MEMO_PREFIX}|${MEMO_FORMAT_VERSION}|${shortId}|${digest}`;
}

export interface ParsedMemo {
  shortId: string;
  digest: string;
}

export function parseMemoPayload(text: string): ParsedMemo | null {
  const match = /^HAIRCUT\|v1\|([A-Z0-9]{10})\|([0-9a-f]{64})$/.exec(text);
  if (!match) return null;
  return { shortId: match[1] as string, digest: match[2] as string };
}
