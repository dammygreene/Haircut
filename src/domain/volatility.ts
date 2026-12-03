import { METHODOLOGY } from "./methodology";
import { D, type Dec } from "./numeric";
import type { CandleInput } from "./types";

export interface VolatilitySummary {
  candleCount: number;
  firstCandleTime: number | null;
  lastCandleTime: number | null;
  /** Annualised standard deviation of daily log returns, in percent. Null with fewer than 3 closes. */
  realisedVolatilityPct: Dec | null;
  /** Largest peak-to-trough fall of the close over the window, in percent. */
  maxDrawdownPct: Dec | null;
}

/**
 * Historical context from OHLCV closes. These are displayed to the user as inputs. They do not
 * feed the stress formula; the methodology keeps the scenario shocks explicit and user-controlled.
 */
export function summariseCandles(candles: CandleInput[]): VolatilitySummary {
  const ordered = [...candles]
    .filter((c) => Number.isFinite(c.time))
    .sort((a, b) => a.time - b.time);
  const closes = ordered
    .map((c) => new D(c.close))
    .filter((v) => v.isFinite() && v.gt(0));

  const base: VolatilitySummary = {
    candleCount: ordered.length,
    firstCandleTime: ordered[0]?.time ?? null,
    lastCandleTime: ordered[ordered.length - 1]?.time ?? null,
    realisedVolatilityPct: null,
    maxDrawdownPct: null,
  };
  if (closes.length < 3) return base;

  const returns: Dec[] = [];
  for (let i = 1; i < closes.length; i += 1) {
    const prev = closes[i - 1] as Dec;
    const cur = closes[i] as Dec;
    returns.push(cur.div(prev).ln());
  }
  const n = returns.length;
  const mean = returns.reduce((acc, r) => acc.add(r), D(0)).div(n);
  const variance = returns
    .reduce((acc, r) => acc.add(r.minus(mean).pow(2)), D(0))
    .div(n - 1);
  const annual = variance.sqrt().mul(D(METHODOLOGY.volatility.annualisationDays).sqrt()).mul(100);

  let peak = closes[0] as Dec;
  let maxDd = D(0);
  for (const close of closes) {
    if (close.gt(peak)) peak = close;
    const dd = peak.minus(close).div(peak);
    if (dd.gt(maxDd)) maxDd = dd;
  }

  return {
    ...base,
    realisedVolatilityPct: annual,
    maxDrawdownPct: maxDd.mul(100),
  };
}
