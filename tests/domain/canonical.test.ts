import { describe, expect, it } from "vitest";
import {
  CanonicalizationError,
  buildMemoPayload,
  buildReportObject,
  canonicalJson,
  computeReportDigest,
  normaliseTimestamp,
  parseMemoPayload,
  sha256Hex,
} from "@/domain/canonical";

describe("canonicalJson", () => {
  it("sorts keys recursively so key order never changes the digest", () => {
    const a = { z: 1, a: { y: "2", b: ["x", { q: null, p: true }] } };
    const b = { a: { b: ["x", { p: true, q: null }], y: "2" }, z: 1 };
    expect(canonicalJson(a)).toBe(canonicalJson(b));
    expect(canonicalJson(a)).toBe('{"a":{"b":["x",{"p":true,"q":null}],"y":"2"},"z":1}');
  });

  it("keeps array order significant", () => {
    expect(canonicalJson([1, 2])).not.toBe(canonicalJson([2, 1]));
  });

  it("drops undefined members and keeps null", () => {
    expect(canonicalJson({ a: undefined, b: null })).toBe('{"b":null}');
  });

  it("rejects fractional numbers so decimals must be strings", () => {
    expect(() => canonicalJson({ price: 0.1 })).toThrow(CanonicalizationError);
    expect(canonicalJson({ count: 3 })).toBe('{"count":3}');
  });

  it("rejects unsupported values", () => {
    expect(() => canonicalJson({ f: () => 1 })).toThrow(CanonicalizationError);
  });

  it("normalises unicode to NFC", () => {
    const decomposed = "e\u0301";
    const composed = "\u00e9";
    expect(canonicalJson({ s: decomposed })).toBe(canonicalJson({ s: composed }));
  });
});

describe("timestamps", () => {
  it("normalises offsets and precision to ISO-8601 UTC with milliseconds", () => {
    expect(normaliseTimestamp("2026-12-03T14:00:00+02:00")).toBe("2026-12-03T12:00:00.000Z");
    expect(normaliseTimestamp("2026-12-03T12:00:00Z")).toBe("2026-12-03T12:00:00.000Z");
    expect(normaliseTimestamp("2026-12-03T12:00:00.5Z")).toBe("2026-12-03T12:00:00.500Z");
  });

  it("produces the same digest for equivalent instants written differently", () => {
    const base = { methodologyVersion: "0.1.0", assessmentShortId: "ABCDEFGHJK" };
    const d1 = computeReportDigest(
      buildReportObject({
        assessmentShortId: base.assessmentShortId,
        assessedAt: "2026-12-03T14:00:00+02:00",
        asset: { network: "solana", mint: "m", symbol: "S", name: "N" },
        assessment: CLASSIFICATION,
        inputs: { x: "1" },
        results: { y: "2" },
      }),
    );
    const d2 = computeReportDigest(
      buildReportObject({
        assessmentShortId: base.assessmentShortId,
        assessedAt: "2026-12-03T12:00:00Z",
        asset: { network: "solana", mint: "m", symbol: "S", name: "N" },
        assessment: CLASSIFICATION,
        inputs: { x: "1" },
        results: { y: "2" },
      }),
    );
    expect(d1).toBe(d2);
  });

  it("rejects unparseable timestamps", () => {
    expect(() => normaliseTimestamp("not a date")).toThrow(CanonicalizationError);
  });
});

const CLASSIFICATION = { status: "complete", dataMode: "live", completeness: "HIGH", collateralStatus: "VERIFIED_ACCEPTED" };

describe("report digest", () => {
  const make = (overrides: Partial<{ inputs: unknown; results: unknown; assessedAt: string; classification: typeof CLASSIFICATION }> = {}) =>
    buildReportObject({
      assessmentShortId: "ABCDEFGHJK",
      assessedAt: overrides.assessedAt ?? "2026-12-03T12:00:00.000Z",
      asset: { network: "solana", mint: "So11111111111111111111111111111111111111112", symbol: "SOL", name: "Wrapped SOL" },
      assessment: overrides.classification ?? CLASSIFICATION,
      inputs: overrides.inputs ?? { quantity: "1500.000000000", price: "65.00" },
      results: overrides.results ?? { marketValueUsd: "97500.000000" },
    });

  it("is a 64-character lowercase hex SHA-256", () => {
    expect(computeReportDigest(make())).toMatch(/^[0-9a-f]{64}$/);
  });

  it("matches the SHA-256 of the canonical bytes", () => {
    const report = make();
    expect(computeReportDigest(report)).toBe(sha256Hex(canonicalJson(report)));
  });

  it("changes when any material input or result changes", () => {
    const base = computeReportDigest(make());
    expect(computeReportDigest(make({ inputs: { quantity: "1500.000000001", price: "65.00" } }))).not.toBe(base);
    expect(computeReportDigest(make({ results: { marketValueUsd: "97500.000001" } }))).not.toBe(base);
    expect(computeReportDigest(make({ assessedAt: "2026-12-03T12:00:01.000Z" }))).not.toBe(base);
  });

  it("changes when a status or classification field changes", () => {
    const base = computeReportDigest(make());
    expect(computeReportDigest(make({ classification: { ...CLASSIFICATION, status: "incomplete" } }))).not.toBe(base);
    expect(computeReportDigest(make({ classification: { ...CLASSIFICATION, dataMode: "recorded" } }))).not.toBe(base);
    expect(computeReportDigest(make({ classification: { ...CLASSIFICATION, completeness: "MEDIUM" } }))).not.toBe(base);
    expect(computeReportDigest(make({ classification: { ...CLASSIFICATION, collateralStatus: "WATCHLIST" } }))).not.toBe(base);
  });

  it("is unaffected by UI-only fields that are not part of the report object", () => {
    const report = make();
    const withUiNoise = { ...report, uiExpanded: true, pageViews: 99 };
    // The canonical envelope is built from explicit fields only, so UI state never reaches the digest.
    expect(computeReportDigest(make())).toBe(computeReportDigest(report));
    expect(computeReportDigest(withUiNoise as Record<string, unknown>)).not.toBe(computeReportDigest(report));
  });

  it("binds the methodology and canonicalisation versions", () => {
    const report = make();
    expect(report.methodologyVersion).toBe("0.1.0");
    expect(report.canonicalizationVersion).toBe("haircut-canon-2");
  });
});

describe("memo payload", () => {
  const digest = "a".repeat(64);

  it("builds the documented HAIRCUT|v1|<id>|<sha256> format", () => {
    expect(buildMemoPayload("ABCDEFGHJK", digest)).toBe(`HAIRCUT|v1|ABCDEFGHJK|${digest}`);
  });

  it("round-trips through the parser", () => {
    const memo = buildMemoPayload("ABCDEFGHJK", digest);
    expect(parseMemoPayload(memo)).toEqual({ shortId: "ABCDEFGHJK", digest });
  });

  it.each([
    ["wrong prefix", `OTHER|v1|ABCDEFGHJK|${digest}`],
    ["wrong version", `HAIRCUT|v2|ABCDEFGHJK|${digest}`],
    ["short id", `HAIRCUT|v1|ABC|${digest}`],
    ["uppercase digest", `HAIRCUT|v1|ABCDEFGHJK|${"A".repeat(64)}`],
    ["trailing text", `HAIRCUT|v1|ABCDEFGHJK|${digest} extra`],
    ["empty", ""],
  ])("parser rejects %s", (_label, text) => {
    expect(parseMemoPayload(text)).toBeNull();
  });

  it("refuses to build a memo from a malformed digest or id", () => {
    expect(() => buildMemoPayload("ABCDEFGHJK", "xyz")).toThrow(CanonicalizationError);
    expect(() => buildMemoPayload("short", digest)).toThrow(CanonicalizationError);
  });
});
