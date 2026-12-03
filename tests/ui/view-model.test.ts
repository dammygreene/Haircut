import { describe, expect, it } from "vitest";
import {
  ageLabel,
  attestationLabel,
  completenessLabel,
  dataLabel,
  formatPct,
  formatUsd,
  formatUsdCompact,
  freshness,
  headline,
  NA,
  severeHaircutNumber,
  type AssessmentSummary,
} from "@/lib/view-model";

const NOW = Date.parse("2026-12-03T12:00:00Z");

function summary(over: Partial<AssessmentSummary> = {}): AssessmentSummary {
  return {
    publicId: "ASKUELKG8G",
    mint: "So11111111111111111111111111111111111111112",
    symbol: "SOL",
    name: "Wrapped SOL",
    assessedAt: "2026-12-03T11:30:00Z",
    status: "incomplete",
    completeness: "MEDIUM",
    completenessReasons: ["No executable quote"],
    collateralStatus: "VERIFIED_ACCEPTED",
    collateralProtocol: "Kamino Lend",
    collateralMaxLtv: "0.74",
    dataMode: "recorded",
    quantity: "1537.634074473",
    referencePriceUsd: "65.0349791671",
    marketValueUsd: "100000.000000",
    quote: { status: "unavailable", reasonCode: "NOT_FOUND", reasonMessage: "404", recoveryUsd: null, haircutPct: null, priceImpactPct: null, routeLabels: [] },
    scenarios: [
      { key: "standard", name: "Standard", status: "computed", priceShockPct: "0", liquidityReductionPct: "0", recoveryUsd: "99705.948908", recoveryPct: "99.7059", haircutPct: "0.2941", baseSource: "MODEL_NO_QUOTE", reason: null, assumptions: [] },
      { key: "severe", name: "Severe", status: "computed", priceShockPct: "25", liquidityReductionPct: "50", recoveryUsd: "74558.923361", recoveryPct: "74.5589", haircutPct: "25.4411", baseSource: "MODEL_NO_QUOTE", reason: null, assumptions: [] },
    ],
    depth: { proxyUsd: "17003847.7308", poolName: "SOL/USDC", sharePct: null, includedPoolCount: 1, excludedPoolCount: 2 },
    flags: [],
    attestationState: "NOT_PUBLISHED",
    evidenceCount: 6,
    methodologyVersion: "0.1.0",
    canonicalizationVersion: "haircut-canon-2",
    ...over,
  };
}

describe("provenance labels", () => {
  it("never labels recorded data as LIVE", () => {
    expect(dataLabel("recorded")).toBe("RECORDED");
    expect(dataLabel("live")).toBe("LIVE");
  });

  it("marks incomplete assessments and never marks them verified", () => {
    expect(completenessLabel({ status: "incomplete", completeness: "MEDIUM" })).toBe("INCOMPLETE");
    expect(completenessLabel({ status: "complete", completeness: "HIGH" })).toBeNull();
  });

  it("only a verified onchain state reads as VERIFIED", () => {
    expect(attestationLabel("ONCHAIN VERIFIED")).toBe("VERIFIED");
    expect(attestationLabel("NOT_PUBLISHED")).toBe("NOT PUBLISHED");
    expect(attestationLabel("FAILED")).toBe("NOT PUBLISHED");
    expect(attestationLabel("PENDING")).toBe("NOT PUBLISHED");
  });
});

describe("freshness", () => {
  it("is current inside the window and stale beyond it", () => {
    expect(freshness("2026-12-03T11:30:00Z", NOW, 180)).toBe("current");
    expect(freshness("2026-12-03T09:00:00Z", NOW, 180)).toBe("current");
    expect(freshness("2026-12-03T08:59:00Z", NOW, 180)).toBe("stale");
  });

  it("treats an unparseable timestamp as stale rather than current", () => {
    expect(freshness("not a date", NOW, 180)).toBe("stale");
  });

  it("describes age in plain units", () => {
    expect(ageLabel("2026-12-03T11:59:40Z", NOW)).toBe("just now");
    expect(ageLabel("2026-12-03T11:30:00Z", NOW)).toBe("30 min ago");
    expect(ageLabel("2026-12-03T06:00:00Z", NOW)).toBe("6 h ago");
    expect(ageLabel("2026-11-20T12:00:00Z", NOW)).toBe("13 days ago");
    expect(ageLabel("garbage", NOW)).toBe("time unknown");
  });
});

describe("formatting never invents a number", () => {
  it("shows Not available for missing or non-numeric values, never zero", () => {
    expect(formatUsd(null)).toBe(NA);
    expect(formatUsd("")).toBe(NA);
    expect(formatUsd("abc")).toBe(NA);
    expect(formatPct(undefined)).toBe(NA);
    expect(formatUsdCompact(null)).toBe(NA);
  });

  it("formats stored decimal strings for display only", () => {
    expect(formatUsd("100000.000000")).toBe("$100,000");
    expect(formatUsd("74558.923361", true)).toBe("$74,558.92");
    expect(formatPct("25.4411")).toBe("25.4%");
    expect(formatUsdCompact("17003847.7308")).toBe("$17M");
  });
});

describe("headline and sort key", () => {
  it("builds the sentence only from the stored severe scenario", () => {
    expect(headline(summary())).toBe("A $100,000 position would be modelled at about $74,559 under severe stress, a 25.4% haircut.");
  });

  it("says plainly when the severe scenario is missing", () => {
    const a = summary({ scenarios: [{ ...summary().scenarios[1]!, status: "withheld", haircutPct: null, recoveryUsd: null }] });
    expect(headline(a)).toMatch(/not available/);
  });

  it("sorts a missing severe value last, not as zero", () => {
    expect(severeHaircutNumber(summary())).toBe(25.4411);
    expect(severeHaircutNumber(summary({ scenarios: [] }))).toBeNull();
  });
});
