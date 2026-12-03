import { describe, expect, it } from "vitest";
import { classifyCollateral, type CollateralSource } from "@/domain/collateral";

const MINT = "So11111111111111111111111111111111111111112";
const NOW = "2026-12-03T12:00:00.000Z";
const base = { protocol: "Kamino Lend", marketId: "M", endpoint: "e", evidenceUrl: "https://example.test/m", fetchedAt: NOW };
const ok = (reserves: CollateralSource extends infer T ? (T extends { ok: true; reserves: infer R } ? R : never) : never): CollateralSource => ({ ok: true, ...base, reserves });

describe("classifyCollateral: four explicit states", () => {
  it("VERIFIED_ACCEPTED when a reserve for the mint has maxLtv > 0", () => {
    const c = classifyCollateral(MINT, ok([{ reserve: "R1", liquidityToken: "SOL", liquidityTokenMint: MINT, maxLtv: "0.74" }]), null);
    expect(c.status).toBe("VERIFIED_ACCEPTED");
    expect(c.reasonCode).toBe("RESERVE_MAX_LTV_POSITIVE");
    expect(c.evidenceReference).toBe("R1");
    expect(c.maxLtv).toBe("0.74");
    expect(c.evidenceUrl).toBe("https://example.test/m");
  });

  it("DELISTED_OR_DISABLED when every reserve for the mint has maxLtv 0", () => {
    const c = classifyCollateral(MINT, ok([{ reserve: "R2", liquidityToken: "SOL", liquidityTokenMint: MINT, maxLtv: "0" }]), null);
    expect(c.status).toBe("DELISTED_OR_DISABLED");
    expect(c.reasonCode).toBe("RESERVE_MAX_LTV_ZERO");
  });

  it("uses the best reserve when the same mint appears in several reserves", () => {
    const c = classifyCollateral(
      MINT,
      ok([
        { reserve: "A", liquidityToken: "USDC", liquidityTokenMint: MINT, maxLtv: "0" },
        { reserve: "B", liquidityToken: "USDC", liquidityTokenMint: MINT, maxLtv: "0.8" },
      ]),
      null,
    );
    expect(c.status).toBe("VERIFIED_ACCEPTED");
    expect(c.evidenceReference).toBe("B");
  });

  it("NOT_VERIFIED with RESERVE_NOT_FOUND when the market has no reserve for the mint", () => {
    const c = classifyCollateral(MINT, ok([{ reserve: "X", liquidityToken: "OTHER", liquidityTokenMint: "OtherMint", maxLtv: "0.5" }]), null);
    expect(c.status).toBe("NOT_VERIFIED");
    expect(c.reasonCode).toBe("RESERVE_NOT_FOUND");
    expect(c.evidenceReference).toBeNull();
  });

  it("WATCHLIST only from an explicit manual review, and never when a reserve decides the status", () => {
    const manual = { status: "WATCHLIST" as const, note: "Analysed, not proven accepted.", reviewer: "r", checkedAt: NOW };
    expect(classifyCollateral(MINT, ok([]), manual).status).toBe("WATCHLIST");
    expect(classifyCollateral(MINT, ok([{ reserve: "R1", liquidityToken: "SOL", liquidityTokenMint: MINT, maxLtv: "0.7" }]), manual).status).toBe("VERIFIED_ACCEPTED");
  });
});

describe("classifyCollateral: never infer acceptance from missing data", () => {
  it("a failed source is NOT_VERIFIED, even when a watchlist note exists", () => {
    const failed: CollateralSource = { ok: false, ...base, code: "UPSTREAM", message: "x" };
    const manual = { status: "WATCHLIST" as const, note: "n", reviewer: "r", checkedAt: NOW };
    const c = classifyCollateral(MINT, failed, manual);
    expect(c.status).toBe("NOT_VERIFIED");
    expect(c.reasonCode).toBe("SOURCE_FAILED");
    expect(c.maxLtv).toBeNull();
  });

  it("no configured source is NOT_VERIFIED", () => {
    const c = classifyCollateral(MINT, null, null);
    expect(c.status).toBe("NOT_VERIFIED");
    expect(c.reasonCode).toBe("SOURCE_NOT_CONFIGURED");
  });

  it("a malformed maxLtv is NOT_VERIFIED, not treated as zero or positive", () => {
    const c = classifyCollateral(MINT, ok([{ reserve: "R", liquidityToken: "SOL", liquidityTokenMint: MINT, maxLtv: "abc" }]), null);
    expect(c.status).toBe("NOT_VERIFIED");
    expect(c.reasonCode).toBe("SOURCE_MALFORMED");
  });

  it("an out-of-range maxLtv is malformed", () => {
    const c = classifyCollateral(MINT, ok([{ reserve: "R", liquidityToken: "SOL", liquidityTokenMint: MINT, maxLtv: "1.5" }]), null);
    expect(c.reasonCode).toBe("SOURCE_MALFORMED");
  });
});
