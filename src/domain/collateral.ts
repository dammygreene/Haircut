/**
 * Collateral status classification (01_PRODUCT_REQUIREMENTS.md FR-05, 08_DATA_INTEGRATIONS.md section 4).
 *
 * Rules, applied in order:
 *  1. Source fetch failed            -> NOT_VERIFIED (SOURCE_FAILED). Failure is never read as acceptance.
 *  2. Source malformed / unparseable -> NOT_VERIFIED (SOURCE_MALFORMED).
 *  3. A reserve for the mint with maxLtv > 0 -> VERIFIED_ACCEPTED (RESERVE_MAX_LTV_POSITIVE).
 *  4. Reserve(s) for the mint, all maxLtv = 0 -> DELISTED_OR_DISABLED (RESERVE_MAX_LTV_ZERO):
 *     the market still lists the asset but its collateral weight is zero.
 *  5. No reserve, curated manual review marks it WATCHLIST -> WATCHLIST (REVIEW_WATCHLIST).
 *  6. No reserve otherwise           -> NOT_VERIFIED (RESERVE_NOT_FOUND).
 *
 * Presence in a DEX pool, a market cap or a CoinGecko listing never produces acceptance.
 */

import { parseDecimal } from "./numeric";
import type { CollateralStatus } from "./provenance";

export interface ReserveEvidence {
  reserve: string;
  liquidityToken: string;
  liquidityTokenMint: string;
  maxLtv: string;
}

export interface CollateralSourceOk {
  ok: true;
  protocol: string;
  marketId: string;
  endpoint: string;
  evidenceUrl: string;
  fetchedAt: string;
  reserves: ReserveEvidence[];
}

export interface CollateralSourceFailed {
  ok: false;
  protocol: string;
  marketId: string;
  endpoint: string;
  evidenceUrl: string;
  fetchedAt: string;
  code: string;
  message: string;
}

export type CollateralSource = CollateralSourceOk | CollateralSourceFailed;

export interface ManualReview {
  status: "WATCHLIST";
  note: string;
  reviewer: string;
  checkedAt: string;
}

export interface CollateralClassification {
  status: CollateralStatus;
  reasonCode: string;
  reviewNote: string;
  protocol: string | null;
  marketId: string | null;
  evidenceType: string;
  evidenceUrl: string | null;
  /** Reserve account(s) that carry the evidence, comma-separated. Null when none apply. */
  evidenceReference: string | null;
  maxLtv: string | null;
  checkedAt: string;
}

export function classifyCollateral(
  mint: string,
  source: CollateralSource | null,
  manual: ManualReview | null,
): CollateralClassification {
  if (source === null) {
    return {
      status: "NOT_VERIFIED",
      reasonCode: "SOURCE_NOT_CONFIGURED",
      reviewNote: "No collateral source is configured, so acceptance cannot be established.",
      protocol: null,
      marketId: null,
      evidenceType: "none",
      evidenceUrl: null,
      evidenceReference: null,
      maxLtv: null,
      checkedAt: manual?.checkedAt ?? new Date(0).toISOString(),
    };
  }

  const base = {
    protocol: source.protocol,
    marketId: source.marketId,
    evidenceType: "Protocol market API (reserve configuration)",
    evidenceUrl: source.evidenceUrl,
    checkedAt: source.fetchedAt,
  };

  if (!source.ok) {
    return {
      ...base,
      status: "NOT_VERIFIED",
      reasonCode: "SOURCE_FAILED",
      reviewNote: `Collateral source did not respond (${source.code}). Acceptance could not be checked, so it is not assumed.`,
      evidenceReference: null,
      maxLtv: null,
    };
  }

  const matches = source.reserves.filter((r) => r.liquidityTokenMint === mint);
  const parsed: { reserve: string; maxLtv: string }[] = [];
  for (const r of matches) {
    const v = parseDecimal(r.maxLtv, { field: "maxLtv", min: "0", max: "1", allowZero: true });
    if (!v.ok || !r.reserve) {
      return {
        ...base,
        status: "NOT_VERIFIED",
        reasonCode: "SOURCE_MALFORMED",
        reviewNote: "The collateral source returned a reserve entry that could not be parsed, so acceptance is not assumed.",
        evidenceReference: null,
        maxLtv: null,
      };
    }
    parsed.push({ reserve: r.reserve, maxLtv: v.value.toFixed() });
  }

  if (parsed.length > 0) {
    const positive = parsed.filter((p) => Number(p.maxLtv) > 0);
    const best = [...parsed].sort((a, b) => Number(b.maxLtv) - Number(a.maxLtv))[0]!;
    if (positive.length > 0) {
      return {
        ...base,
        status: "VERIFIED_ACCEPTED",
        reasonCode: "RESERVE_MAX_LTV_POSITIVE",
        reviewNote: `${source.protocol} market lists a reserve for this mint with maximum LTV ${best.maxLtv}.`,
        evidenceReference: positive.map((p) => p.reserve).join(","),
        maxLtv: best.maxLtv,
      };
    }
    return {
      ...base,
      status: "DELISTED_OR_DISABLED",
      reasonCode: "RESERVE_MAX_LTV_ZERO",
      reviewNote: `${source.protocol} market lists a reserve for this mint, but its maximum LTV is 0, so it cannot be used as collateral there.`,
      evidenceReference: parsed.map((p) => p.reserve).join(","),
      maxLtv: "0",
    };
  }

  if (manual?.status === "WATCHLIST") {
    return {
      ...base,
      status: "WATCHLIST",
      reasonCode: "REVIEW_WATCHLIST",
      reviewNote: manual.note,
      evidenceReference: null,
      maxLtv: null,
      checkedAt: manual.checkedAt,
    };
  }

  return {
    ...base,
    status: "NOT_VERIFIED",
    reasonCode: "RESERVE_NOT_FOUND",
    reviewNote: `${source.protocol} main market has no reserve for this mint. Acceptance is not verified.`,
    evidenceReference: null,
    maxLtv: null,
  };
}
