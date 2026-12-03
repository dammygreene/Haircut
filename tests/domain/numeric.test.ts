import { describe, expect, it } from "vitest";
import { D, humanToRawFloor, parseDecimal, rawToHuman, toFixedString } from "@/domain/numeric";

describe("parseDecimal", () => {
  const field = "Quantity";

  it("accepts plain decimal strings", () => {
    const r = parseDecimal("1250.75", { field, min: "0", allowZero: false });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.toFixed()).toBe("1250.75");
  });

  it.each([
    ["", "is required"],
    ["   ", "is required"],
    ["-5", "must not be negative"],
    ["+5", "must not be negative"],
    ["NaN", "plain decimal"],
    ["Infinity", "plain decimal"],
    ["1e6", "plain decimal"],
    ["1,000", "without commas"],
    ["1 000", "without commas"],
    ["abc", "plain decimal"],
    ["1.2.3", "plain decimal"],
  ])("rejects %j with a readable message (%s)", (input, fragment) => {
    const r = parseDecimal(input, { field, min: "0" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain(fragment);
  });

  it("rejects non-string input", () => {
    const r = parseDecimal(12 as unknown, { field });
    expect(r.ok).toBe(false);
  });

  it("enforces zero and bounds", () => {
    expect(parseDecimal("0", { field, allowZero: false }).ok).toBe(false);
    expect(parseDecimal("0", { field, allowZero: true, min: "0" }).ok).toBe(true);
    const tooBig = parseDecimal("101", { field, min: "0", max: "100" });
    expect(tooBig.ok).toBe(false);
    if (!tooBig.ok) expect(tooBig.error).toContain("at most 100");
    const tooSmall = parseDecimal("-0.1", { field, min: "0" });
    expect(tooSmall.ok).toBe(false);
  });

  it("enforces maximum decimal places", () => {
    const r = parseDecimal("1.1234567", { field, maxDp: 6 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("at most 6 decimal places");
  });

  it("rejects absurdly long input", () => {
    const r = parseDecimal("1".repeat(60), { field });
    expect(r.ok).toBe(false);
  });
});

describe("decimal conversions", () => {
  it("converts raw base units to human units without floating point error", () => {
    expect(rawToHuman("1000000000", 9).toFixed()).toBe("1");
    expect(rawToHuman("64537371", 6).toFixed()).toBe("64.537371");
    expect(rawToHuman("1", 9).toFixed()).toBe("0.000000001");
  });

  it("rounds raw quantities down so the quote never exceeds the requested amount", () => {
    expect(humanToRawFloor(new D("1.0000000019"), 9)).toBe("1000000001");
    expect(humanToRawFloor(new D("0.0000000019"), 9)).toBe("1");
    expect(humanToRawFloor(new D("2.5"), 0)).toBe("2");
  });

  it("formats fixed decimal strings with half-up rounding and no exponent", () => {
    expect(toFixedString(new D("2.345"), 2)).toBe("2.35");
    expect(toFixedString(new D("1e25"), 2)).toBe("10000000000000000000000000.00");
    expect(toFixedString(new D("0.0000001"), 6)).toBe("0.000000");
  });
});
