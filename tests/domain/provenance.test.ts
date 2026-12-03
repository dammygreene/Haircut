import { describe, expect, it } from "vitest";
import { classifyFreshness, dataQualityBucket, formatUtc, snapshotLabel } from "@/domain/provenance";
import { summariseCandles } from "@/domain/volatility";

const NOW = Date.parse("2026-12-03T12:00:00.000Z");

describe("classifyFreshness", () => {
  it("is fresh within the threshold and stale beyond it", () => {
    expect(classifyFreshness("2026-12-03T11:59:30.000Z", NOW, 60)).toBe("fresh");
    expect(classifyFreshness("2026-12-03T11:58:00.000Z", NOW, 60)).toBe("stale");
  });

  it("is unknown when no time is available, never fresh", () => {
    expect(classifyFreshness(null, NOW, 60)).toBe("unknown");
    expect(classifyFreshness("garbage", NOW, 60)).toBe("unknown");
  });
});

describe("snapshotLabel", () => {
  it("is SNAPSHOT inside the window and STALE after it", () => {
    expect(snapshotLabel("2026-12-03T11:30:00.000Z", NOW, 180)).toBe("SNAPSHOT");
    expect(snapshotLabel("2026-12-03T08:00:00.000Z", NOW, 180)).toBe("STALE");
  });
});

describe("dataQualityBucket", () => {
  it("classifies low completeness and missing timestamps as incomplete", () => {
    expect(dataQualityBucket({ assessedAt: "2026-12-03T11:59:00.000Z", completeness: "LOW", nowMs: NOW, staleAfterMinutes: 180 })).toBe("INCOMPLETE");
    expect(dataQualityBucket({ assessedAt: null, completeness: "HIGH", nowMs: NOW, staleAfterMinutes: 180 })).toBe("INCOMPLETE");
  });

  it("separates current and stale complete assessments", () => {
    expect(dataQualityBucket({ assessedAt: "2026-12-03T11:59:00.000Z", completeness: "HIGH", nowMs: NOW, staleAfterMinutes: 180 })).toBe("CURRENT");
    expect(dataQualityBucket({ assessedAt: "2026-12-03T06:00:00.000Z", completeness: "MEDIUM", nowMs: NOW, staleAfterMinutes: 180 })).toBe("STALE");
  });
});

describe("formatUtc", () => {
  it("always shows an explicit UTC time", () => {
    expect(formatUtc("2026-12-03T09:05:59.123Z")).toBe("2026-12-03 09:05 UTC");
    expect(formatUtc(null)).toBe("Not available");
  });
});

describe("summariseCandles", () => {
  const closes = [100, 110, 99, 120, 80];
  const candles = closes.map((c, i) => ({
    time: 1_700_000_000 + i * 86_400,
    open: String(c),
    high: String(c),
    low: String(c),
    close: String(c),
    volume: "1",
  }));

  it("computes maximum drawdown from the running peak", () => {
    const s = summariseCandles(candles);
    // Peak 120 falls to 80: (120 - 80) / 120 = 33.3333 %
    expect(s.maxDrawdownPct?.toDecimalPlaces(4).toFixed()).toBe("33.3333");
  });

  it("sorts candles chronologically before computing", () => {
    const s = summariseCandles([...candles].reverse());
    expect(s.firstCandleTime).toBe(candles[0]?.time);
    expect(s.lastCandleTime).toBe(candles[candles.length - 1]?.time);
    expect(s.maxDrawdownPct?.toDecimalPlaces(4).toFixed()).toBe("33.3333");
  });

  it("returns null measures with fewer than three closes", () => {
    const s = summariseCandles(candles.slice(0, 2));
    expect(s.realisedVolatilityPct).toBeNull();
    expect(s.maxDrawdownPct).toBeNull();
    expect(s.candleCount).toBe(2);
  });

  it("gives zero volatility and zero drawdown for a flat series", () => {
    const flat = Array.from({ length: 10 }, (_, i) => ({ ...candles[0]!, time: 1_700_000_000 + i * 86_400 }));
    const s = summariseCandles(flat);
    expect(s.realisedVolatilityPct?.toFixed()).toBe("0");
    expect(s.maxDrawdownPct?.toFixed()).toBe("0");
  });
});
