import { buildReportObject, computeReportDigest, type AssessmentClassification } from "./canonical";

/**
 * The single definition of "the report" that gets hashed. Both the refresh pipeline and the
 * verifier call this, so the two cannot drift. Inputs are the stored input snapshot, which
 * already carries the asset identity used in the envelope.
 */
export interface StoredAssessmentParts {
  publicId: string;
  assessedAt: string;
  /** Status columns of the assessment row. Bound into the digest so they cannot change unnoticed. */
  classification: AssessmentClassification;
  inputs: unknown;
  results: unknown;
}

export function assetFromInputs(inputs: unknown): { network: string; mint: string; symbol: string; name: string } {
  const riskInput = (inputs as { riskInput?: { asset?: { network?: unknown; mint?: unknown; symbol?: unknown; name?: unknown } } } | null)?.riskInput;
  const a = riskInput?.asset;
  if (!a || typeof a.network !== "string" || typeof a.mint !== "string" || typeof a.symbol !== "string" || typeof a.name !== "string") {
    throw new Error("Stored assessment inputs do not contain an asset identity.");
  }
  return { network: a.network, mint: a.mint, symbol: a.symbol, name: a.name };
}

export function assessmentReport(parts: StoredAssessmentParts): Record<string, unknown> {
  return buildReportObject({
    assessmentShortId: parts.publicId,
    assessedAt: parts.assessedAt,
    asset: assetFromInputs(parts.inputs),
    assessment: parts.classification,
    inputs: parts.inputs,
    results: parts.results,
  });
}

export function assessmentDigest(parts: StoredAssessmentParts): string {
  return computeReportDigest(assessmentReport(parts));
}
