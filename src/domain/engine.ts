import { evaluatePools, type PoolDecision } from "./pools";
import { METHODOLOGY, METHODOLOGY_VERSION, type ScenarioKey } from "./methodology";
import { D, type Dec, ONE, ZERO, isPositiveFinite, parseDecimal, rawToHuman, toFixedString } from "./numeric";
import { summariseCandles, type VolatilitySummary } from "./volatility";
import type { RiskInput, TradeSample } from "./types";

/**
 * The HAIRCUT risk engine (methodology 0.1.0).
 *
 * Pure and deterministic: the output depends only on the RiskInput. It never calls a provider,
 * never reads the clock and never uses floating-point arithmetic. The leaderboard, the asset page,
 * the simulator and stored assessments all call this function.
 *
 * Formulas (see 07_RISK_METHODOLOGY.md):
 *   MarketValueUSD      = Q * P
 *   QuoteRecoveryUSD    = O * Pout                  (O from the route quote, Pout from CoinGecko)
 *   QuoteHaircutPct     = max(0, 1 - QuoteRecovery / MarketValue) * 100
 *   impact(MV, D)       = min(maxImpact, c * (MV / max(D, minDepth)) ^ e)
 *   BaseRecovery        = QuoteRecovery, or MV * (1 - impact(MV, D)) when no quote is available
 *   AdditionalImpact    = 1 - (1 - impact(MV, D*(1-l))) / (1 - impact(MV, D))     (>= 0)
 *   ScenarioRecovery    = BaseRecovery * (1 - s) * (1 - AdditionalImpact)
 *   ScenarioHaircutPct  = max(0, 1 - ScenarioRecovery / MV) * 100
 *   DebtShortfallUSD    = max(0, Debt - ScenarioRecovery)
 * where s is the price shock and l the liquidity reduction, both as decimals.
 */

export type ScenarioStatus = "computed" | "withheld" | "unavailable";
export type ResultLabel = "QUOTE-BASED" | "SIMULATED";

export interface QuoteResult {
  status: "ok" | "unavailable";
  reasonCode: string | null;
  reasonMessage: string | null;
  outputSymbol: string | null;
  outputAmount: string | null;
  recoveryUsd: string | null;
  haircutPct: string | null;
  priceImpactPct: string | null;
  routeLabels: string[];
  label: "QUOTE-BASED" | null;
}

export interface ScenarioResult {
  key: ScenarioKey;
  name: string;
  priceShockPct: string;
  liquidityReductionPct: string;
  status: ScenarioStatus;
  reason: string | null;
  baseSource: "QUOTE" | "MODEL_NO_QUOTE" | null;
  baseRecoveryUsd: string | null;
  additionalImpactPct: string | null;
  recoveryUsd: string | null;
  recoveryPct: string | null;
  haircutPct: string | null;
  debtShortfallUsd: string | null;
  label: ResultLabel | null;
  assumptions: string[];
}

export interface DepthResult {
  proxyUsd: string | null;
  poolAddress: string | null;
  poolName: string | null;
  sharePct: string | null;
  includedPoolCount: number;
  excludedPoolCount: number;
  definition: string;
  baseImpactPct: string | null;
}

export interface RiskResult {
  methodologyVersion: string;
  quantity: string;
  assessedAt: string;
  referencePriceUsd: string | null;
  marketValueUsd: string | null;
  completeness: { level: "HIGH" | "MEDIUM" | "LOW"; reasons: string[] };
  flags: string[];
  priceCheck: {
    status: "consistent" | "divergent" | "no_pools" | "unavailable";
    poolMedianPriceUsd: string | null;
    divergencePct: string | null;
  };
  depth: DepthResult;
  pools: PoolDecision[];
  quote: QuoteResult;
  scenarios: ScenarioResult[];
  volatility: {
    candleCount: number;
    firstCandleAt: string | null;
    lastCandleAt: string | null;
    realisedVolatilityPct: string | null;
    maxDrawdownPct: string | null;
  } | null;
  trades: TradeSample | null;
  debtUsd: string | null;
  notes: string[];
}

export class RiskInputError extends Error {
  readonly issues: string[];
  constructor(issues: string[]) {
    super(`Invalid risk input: ${issues.join("; ")}`);
    this.name = "RiskInputError";
    this.issues = issues;
  }
}

const MIN_DEPTH = new D(METHODOLOGY.depth.minimumDepthUsd);
const IMPACT_COEF = new D(METHODOLOGY.impact.coefficient);
const IMPACT_EXP = new D(METHODOLOGY.impact.exponent);
const MAX_IMPACT = new D(METHODOLOGY.impact.maxImpact);
const PCT = D(100);

/** Modelled execution impact as a fraction of value. Bounded to [0, maxImpact]. */
export function impactFraction(marketValue: Dec, depth: Dec): Dec {
  const effectiveDepth = depth.gt(MIN_DEPTH) ? depth : MIN_DEPTH;
  const ratio = marketValue.div(effectiveDepth);
  const raw = IMPACT_COEF.mul(ratio.pow(IMPACT_EXP));
  return raw.gt(MAX_IMPACT) ? MAX_IMPACT : raw;
}

function usd(value: Dec): string {
  return toFixedString(value, 6);
}

function pct(value: Dec): string {
  return toFixedString(value, 4);
}

function price(value: Dec): string {
  return value.toSignificantDigits(12).toFixed();
}

function validatePercent(raw: string, field: string, max: string, issues: string[]): Dec | null {
  const parsed = parseDecimal(raw, { field, min: "0", max, maxDp: 6 });
  if (!parsed.ok) {
    issues.push(parsed.error);
    return null;
  }
  return parsed.value;
}

/** Run the full methodology over one immutable input bundle. */
export function runRiskEngine(input: RiskInput): RiskResult {
  const issues: string[] = [];

  if (input.methodologyVersion !== METHODOLOGY_VERSION) {
    issues.push(
      `Input was prepared for methodology ${input.methodologyVersion}, but this engine is ${METHODOLOGY_VERSION}.`,
    );
  }

  const quantityParsed = parseDecimal(input.quantity, {
    field: "Quantity",
    min: "0",
    allowZero: false,
    maxDp: METHODOLOGY.limits.maxQuantityTokensDp,
  });
  if (!quantityParsed.ok) issues.push(quantityParsed.error);
  const quantity = quantityParsed.ok ? quantityParsed.value : null;

  let debt: Dec | null = null;
  if (input.debtUsd !== null) {
    const debtParsed = parseDecimal(input.debtUsd, {
      field: "Debt",
      min: "0",
      max: METHODOLOGY.limits.maxDebtUsd,
      maxDp: 2,
    });
    if (!debtParsed.ok) issues.push(debtParsed.error);
    else debt = debtParsed.value;
  }

  const scenarioInputs = input.scenarios.map((s) => {
    const shock = validatePercent(s.priceShockPct, `${s.label} price shock`, METHODOLOGY.limits.maxShockPct, issues);
    const reduction = validatePercent(
      s.liquidityReductionPct,
      `${s.label} liquidity reduction`,
      METHODOLOGY.limits.maxLiquidityReductionPct,
      issues,
    );
    return { spec: s, shock, reduction };
  });

  if (issues.length > 0) {
    throw new RiskInputError(issues);
  }
  const Q = quantity as Dec;

  const assessedAtMs = Date.parse(input.assessedAt);
  const notes: string[] = [...input.dataNotes];
  const flags: string[] = [];
  const completenessLow: string[] = [];
  const completenessMedium: string[] = [];

  // ---- Reference price and market value -------------------------------------------------------
  const refRaw = input.reference.priceUsd;
  const refPrice = refRaw !== null ? new D(refRaw) : null;
  const referencePrice = refPrice && isPositiveFinite(refPrice) ? refPrice : null;
  const referenceObservedAt = input.reference.source.observedAt ?? input.reference.source.fetchedAt;
  const priceAgeSec = (assessedAtMs - Date.parse(referenceObservedAt)) / 1000;
  const priceStale = referencePrice !== null && priceAgeSec > METHODOLOGY.reference.priceFreshSeconds;
  if (referencePrice === null) {
    flags.push("REFERENCE_PRICE_UNAVAILABLE");
    completenessLow.push("Reference price is unavailable from CoinGecko.");
  }
  if (priceStale) {
    flags.push("PRICE_STALE");
    completenessLow.push(
      `Reference price observation is ${Math.round(priceAgeSec)} seconds old, above the ${METHODOLOGY.reference.priceFreshSeconds}-second limit.`,
    );
  }
  const marketValue = referencePrice ? Q.mul(referencePrice) : null;

  // ---- Pool evaluation: reference cross-check and depth proxy -------------------------------
  const poolEval = evaluatePools(input.asset.mint, input.pools, input.assessedAt);
  const includedCount = poolEval.included.length;
  const excludedCount = poolEval.decisions.length - includedCount;
  const medianPrice = poolEval.weightedMedianPriceUsd;

  let priceCheckStatus: RiskResult["priceCheck"]["status"] = "unavailable";
  let divergencePct: Dec | null = null;
  if (referencePrice && medianPrice) {
    divergencePct = referencePrice.minus(medianPrice).abs().div(medianPrice).mul(100);
    priceCheckStatus = divergencePct.gt(METHODOLOGY.reference.maxDivergencePct) ? "divergent" : "consistent";
  } else if (referencePrice && includedCount === 0) {
    priceCheckStatus = "no_pools";
  }
  if (priceCheckStatus === "divergent" && divergencePct) {
    flags.push("PRICE_DIVERGENCE");
    completenessLow.push(
      `Reference price differs from the included pool median by ${pct(divergencePct)}%, above the ${METHODOLOGY.reference.maxDivergencePct}% limit.`,
    );
  }
  if (includedCount < 2) {
    completenessMedium.push(`Only ${includedCount} pool(s) passed the inclusion policy; at least 2 are expected.`);
  }
  if (poolEval.depthProxyUsd === null) {
    flags.push("DEPTH_PROXY_UNAVAILABLE");
    completenessMedium.push("No included pool provides a depth proxy.");
  }

  const depthProxy = poolEval.depthProxyUsd;
  const baseImpact = marketValue && depthProxy ? impactFraction(marketValue, depthProxy) : null;

  // ---- Volatility context -----------------------------------------------------------------
  const volSummary: VolatilitySummary | null = input.volatility ? summariseCandles(input.volatility.candles) : null;
  const candleCount = volSummary?.candleCount ?? 0;
  if (candleCount < METHODOLOGY.volatility.minCandles) {
    completenessMedium.push(
      `Fewer than ${METHODOLOGY.volatility.minCandles} usable daily candles for historical context.`,
    );
  }

  // ---- Output price and quote -----------------------------------------------------------
  const outputPriceRaw = input.outputPrice.priceUsd;
  const outputPrice = outputPriceRaw !== null ? new D(outputPriceRaw) : null;
  const outputPriceUsd = outputPrice && isPositiveFinite(outputPrice) ? outputPrice : null;
  if (outputPriceUsd === null) {
    notes.push(`${input.outputPrice.symbol} reference price is unavailable, so quote output cannot be converted to USD.`);
  }

  const quoteIn = input.quote;
  let quote: QuoteResult;
  let quoteRecovery: Dec | null = null;
  if (!quoteIn) {
    quote = unavailableQuote("NOT_REQUESTED", "No route quote was requested for this assessment.", input);
  } else if (quoteIn.status !== "ok") {
    quote = unavailableQuote(quoteIn.reasonCode ?? "PROVIDER_ERROR", quoteIn.reasonMessage ?? "Route quote unavailable.", input);
  } else if (!quoteIn.outputRawAmount || quoteIn.outputDecimals === null || new D(quoteIn.outputRawAmount).lte(0)) {
    quote = unavailableQuote("EMPTY_ROUTE", "The provider returned no positive output amount.", input);
  } else if (!outputPriceUsd) {
    quote = unavailableQuote("OUTPUT_PRICE_UNAVAILABLE", `${input.outputPrice.symbol} price is unavailable, so the quote cannot be valued in USD.`, input);
  } else {
    const outputAmount = rawToHuman(quoteIn.outputRawAmount, quoteIn.outputDecimals);
    quoteRecovery = outputAmount.mul(outputPriceUsd);
    const haircut = marketValue ? D.max(ZERO, ONE.minus(quoteRecovery.div(marketValue))).mul(PCT) : null;
    quote = {
      status: "ok",
      reasonCode: null,
      reasonMessage: null,
      outputSymbol: input.outputPrice.symbol,
      outputAmount: toFixedString(outputAmount, quoteIn.outputDecimals),
      recoveryUsd: usd(quoteRecovery),
      haircutPct: haircut ? pct(haircut) : null,
      priceImpactPct: quoteIn.priceImpactPct,
      routeLabels: quoteIn.routeLabels,
      label: "QUOTE-BASED",
    };
    const quoteAgeSec = (assessedAtMs - Date.parse(quoteIn.source.fetchedAt)) / 1000;
    if (quoteAgeSec > METHODOLOGY.reference.quoteFreshSeconds) {
      notes.push(`Route quote was captured ${Math.round(quoteAgeSec)} seconds before evaluation. It is a snapshot, not a current route.`);
    }
  }
  if (quote.status !== "ok") {
    flags.push("QUOTE_UNAVAILABLE");
    completenessMedium.push(`No current route quote: ${quote.reasonMessage}`);
  }

  // ---- Completeness -----------------------------------------------------------------------
  const level: RiskResult["completeness"]["level"] =
    completenessLow.length > 0 ? "LOW" : completenessMedium.length > 0 ? "MEDIUM" : "HIGH";
  const completenessReasons = [...completenessLow, ...completenessMedium];
  if (completenessReasons.length === 0) completenessReasons.push("Price, pools, quote and history are all present and consistent.");

  // ---- Scenarios -------------------------------------------------------------------------
  const scenarios: ScenarioResult[] = scenarioInputs.map(({ spec, shock, reduction }) => {
    const s = shock as Dec;
    const l = reduction as Dec;
    const base: Omit<ScenarioResult, "status" | "reason" | "label"> = {
      key: spec.key,
      name: spec.label,
      priceShockPct: spec.priceShockPct,
      liquidityReductionPct: spec.liquidityReductionPct,
      baseSource: null,
      baseRecoveryUsd: null,
      additionalImpactPct: null,
      recoveryUsd: null,
      recoveryPct: null,
      haircutPct: null,
      debtShortfallUsd: null,
      assumptions: [],
    };
    const unavailable = (reason: string): ScenarioResult => ({
      ...base,
      status: "unavailable",
      reason,
      label: null,
    });

    if (marketValue === null) {
      return unavailable("Reference price is unavailable, so the market value and recovery cannot be calculated.");
    }
    if (completenessLow.length > 0) {
      return {
        ...base,
        status: "withheld",
        reason: "Input completeness is LOW. Recovery figures are withheld until the price inputs are current and consistent.",
        label: null,
      };
    }

    let baseRecovery: Dec;
    let baseSource: "QUOTE" | "MODEL_NO_QUOTE";
    if (quoteRecovery !== null) {
      baseRecovery = quoteRecovery;
      baseSource = "QUOTE";
    } else if (baseImpact !== null) {
      baseRecovery = marketValue.mul(ONE.minus(baseImpact));
      baseSource = "MODEL_NO_QUOTE";
    } else {
      return unavailable("No route quote and no depth proxy are available, so there is no base to stress.");
    }

    const stressed = s.gt(0) || l.gt(0);
    if (l.gt(0) && depthProxy === null) {
      return unavailable("A liquidity reduction needs a depth proxy, and none is available for this asset.");
    }

    let additional: Dec = ZERO;
    if (l.gt(0) && depthProxy !== null && baseImpact !== null) {
      const stressedImpact = impactFraction(marketValue, depthProxy.mul(ONE.minus(l.div(100))));
      const composed = ONE.minus(ONE.minus(stressedImpact).div(ONE.minus(baseImpact)));
      additional = D.max(ZERO, D.min(composed, MAX_IMPACT));
    }

    const recovery = baseRecovery.mul(ONE.minus(s.div(PCT))).mul(ONE.minus(additional));
    const haircut = D.max(ZERO, ONE.minus(recovery.div(marketValue))).mul(PCT);
    const debtShortfall = debt ? D.max(ZERO, debt.minus(recovery)) : null;

    const label: ResultLabel = !stressed && baseSource === "QUOTE" ? "QUOTE-BASED" : "SIMULATED";

    const assumptions: string[] = [];
    assumptions.push(
      baseSource === "QUOTE"
        ? `Base recovery: the current route quote for ${toFixedString(Q, 9).replace(/\.?0+$/, "")} ${input.asset.symbol} (point-in-time, not executed).`
        : `Base recovery: modelled from the depth proxy because no route quote is available. Market value x (1 - ${pct(baseImpact as Dec)}% impact).`,
    );
    assumptions.push(`Price shock: -${toFixedString(s, 2)}% applied to the base recovery.`);
    if (l.gt(0) && depthProxy !== null) {
      assumptions.push(
        `Liquidity reduction: -${toFixedString(l, 2)}% of the depth proxy (${usd(depthProxy)} USD becomes ${usd(depthProxy.mul(ONE.minus(l.div(100))))} USD).`,
      );
    } else {
      assumptions.push("Liquidity reduction: none in this scenario.");
    }
    assumptions.push(`Additional execution impact: ${pct(additional.mul(PCT))}% from the impact model.`);

    return {
      ...base,
      status: "computed",
      reason: null,
      baseSource,
      baseRecoveryUsd: usd(baseRecovery),
      additionalImpactPct: pct(additional.mul(PCT)),
      recoveryUsd: usd(recovery),
      recoveryPct: pct(recovery.div(marketValue).mul(PCT)),
      haircutPct: pct(haircut),
      debtShortfallUsd: debtShortfall ? usd(debtShortfall) : null,
      label,
      assumptions,
    };
  });

  const depthResult: DepthResult = {
    proxyUsd: depthProxy ? usd(depthProxy) : null,
    poolAddress: poolEval.depthPool?.address ?? null,
    poolName: poolEval.depthPool?.name ?? null,
    sharePct: poolEval.depthPoolSharePct ? pct(poolEval.depthPoolSharePct) : null,
    includedPoolCount: includedCount,
    excludedPoolCount: excludedCount,
    definition: METHODOLOGY.depth.definition,
    baseImpactPct: baseImpact ? pct(baseImpact.mul(PCT)) : null,
  };

  return {
    methodologyVersion: METHODOLOGY_VERSION,
    quantity: toFixedString(Q, METHODOLOGY.limits.maxQuantityTokensDp),
    assessedAt: input.assessedAt,
    referencePriceUsd: referencePrice ? price(referencePrice) : null,
    marketValueUsd: marketValue ? usd(marketValue) : null,
    completeness: { level, reasons: completenessReasons },
    flags,
    priceCheck: {
      status: priceCheckStatus,
      poolMedianPriceUsd: medianPrice ? price(medianPrice) : null,
      divergencePct: divergencePct ? pct(divergencePct) : null,
    },
    depth: depthResult,
    pools: poolEval.decisions,
    quote,
    scenarios,
    volatility: volSummary ? volatilityResult(volSummary) : null,
    trades: input.trades,
    debtUsd: debt ? usd(debt) : null,
    notes,
  };
}

function isoOrNull(seconds: number | null): string | null {
  return seconds === null ? null : new Date(seconds * 1000).toISOString();
}

function volatilityResult(v: VolatilitySummary): RiskResult["volatility"] {
  return {
    candleCount: v.candleCount,
    firstCandleAt: isoOrNull(v.firstCandleTime),
    lastCandleAt: isoOrNull(v.lastCandleTime),
    realisedVolatilityPct: v.realisedVolatilityPct ? pct(v.realisedVolatilityPct) : null,
    maxDrawdownPct: v.maxDrawdownPct ? pct(v.maxDrawdownPct) : null,
  };
}

function unavailableQuote(code: string, message: string, input: RiskInput): QuoteResult {
  void input;
  return {
    status: "unavailable",
    reasonCode: code,
    reasonMessage: message,
    outputSymbol: null,
    outputAmount: null,
    recoveryUsd: null,
    haircutPct: null,
    priceImpactPct: null,
    routeLabels: [],
    label: null,
  };
}
