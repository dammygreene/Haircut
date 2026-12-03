import type { Freshness } from "./types";

/**
 * Provenance labels (01_PRODUCT_REQUIREMENTS.md FR-07). Every figure in the UI carries exactly
 * one classification. Keeping the label derivation here means the rules are unit-tested once.
 */

export type ProvenanceLabel =
  | "LIVE DATA"
  | "SNAPSHOT"
  | "STALE"
  | "QUOTE-BASED"
  | "SIMULATED"
  | "ONCHAIN VERIFIED";

export type CollateralStatus = "VERIFIED_ACCEPTED" | "WATCHLIST" | "NOT_VERIFIED" | "DELISTED_OR_DISABLED";

export const COLLATERAL_STATUS_LABEL: Record<CollateralStatus, string> = {
  VERIFIED_ACCEPTED: "Verified collateral",
  WATCHLIST: "Watchlist",
  NOT_VERIFIED: "Not verified",
  DELISTED_OR_DISABLED: "Disabled as collateral",
};

export type AttestationState = "NOT_PUBLISHED" | "PENDING" | "ONCHAIN VERIFIED" | "FAILED";

/** Freshness of a provider observation against a threshold. Missing time means unknown. */
export function classifyFreshness(
  observedOrFetchedAt: string | null,
  nowMs: number,
  thresholdSeconds: number,
): Freshness {
  if (!observedOrFetchedAt) return "unknown";
  const t = Date.parse(observedOrFetchedAt);
  if (Number.isNaN(t)) return "unknown";
  const ageSec = (nowMs - t) / 1000;
  return ageSec <= thresholdSeconds ? "fresh" : "stale";
}

/**
 * Label for a value taken from a persisted assessment. A live provider observation within its
 * threshold is LIVE DATA. Otherwise a persisted value is a SNAPSHOT, or STALE once it is older
 * than the snapshot window.
 */
export function snapshotLabel(
  assessedAt: string,
  nowMs: number,
  staleAfterMinutes: number,
): "SNAPSHOT" | "STALE" {
  const t = Date.parse(assessedAt);
  if (Number.isNaN(t)) return "STALE";
  return (nowMs - t) / 60_000 <= staleAfterMinutes ? "SNAPSHOT" : "STALE";
}

/** Data-quality bucket used by the leaderboard filter: Current, Stale or Incomplete. */
export type DataQualityBucket = "CURRENT" | "STALE" | "INCOMPLETE";

export function dataQualityBucket(args: {
  assessedAt: string | null;
  completeness: "HIGH" | "MEDIUM" | "LOW" | null;
  nowMs: number;
  staleAfterMinutes: number;
}): DataQualityBucket {
  if (!args.assessedAt || args.completeness === null || args.completeness === "LOW") return "INCOMPLETE";
  return snapshotLabel(args.assessedAt, args.nowMs, args.staleAfterMinutes) === "STALE" ? "STALE" : "CURRENT";
}

/** Plain-English freshness text, always with an explicit UTC time. */
export function formatUtc(iso: string | null): string {
  if (!iso) return "Not available";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "Not available";
  return `${new Date(t).toISOString().replace("T", " ").slice(0, 16)} UTC`;
}
