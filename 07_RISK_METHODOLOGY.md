# 07. Risk Methodology

> This document defines the initial methodology. It is a transparent analytical model, not a guarantee, oracle or substitute for a protocol's own risk process. The implementation must version every methodology change.

## 1. Terminology

- **Reference price:** provider-reported token price used to mark the requested quantity.
- **Market value:** requested token quantity multiplied by reference price.
- **Quote-based recovery:** output amount returned by a point-in-time swap route quote for the exact sell quantity. It is not an executed trade.
- **Simulated recovery:** model output under explicit price and liquidity stress assumptions.
- **Haircut:** the percentage difference between market value and a selected recovery estimate.
- **Potential debt shortfall:** debt amount minus the selected recovery estimate, floored at zero.
- **Collateral acceptance:** evidence that a particular lending market currently accepts the asset. It is separate from market-risk assessment.

## 2. Core equations

For token quantity `Q` and reference price `P`:

```text
MarketValueUSD = Q * P
```

For a quote returned in output token units `O` with output-token USD price `Pout`:

```text
QuoteRecoveryUSD = O * Pout
QuoteHaircutPct = max(0, 1 - QuoteRecoveryUSD / MarketValueUSD) * 100
```

Only compute the quote haircut when both market value and quote output are valid, fresh and positive. If output is USDC, do not blindly assume a fixed $1 price in the model; use a current supported price reference and show the conversion source. A configured peg may be used for display only with an explicit note.

For a scenario with price shock `s`, liquidity reduction `l` and modelled additional execution-impact factor `i`:

```text
ScenarioRecoveryUSD = QuoteRecoveryUSD * (1 - s) * (1 - l) * (1 - i)
ScenarioHaircutPct = max(0, 1 - ScenarioRecoveryUSD / MarketValueUSD) * 100
DebtShortfallUSD = max(0, DebtUSD - ScenarioRecoveryUSD)
```

All percentages are decimals in calculations, e.g. 20% = `0.20`. Validate each input is between 0 and the configured maximum. The precise definition and calibration of `i` must be stored with the assessment.

## 3. Reference price selection

Preferred initial source: CoinGecko Onchain token price for the Solana mint, cross-checked against the top relevant pools where possible.

The system should:

1. Fetch token details and onchain price.
2. Fetch top pools for the mint.
3. Reject pools with mismatched base/quote mint relationships or incomplete data.
4. Compare pool prices and flag outliers.
5. Use a transparent weighted/robust reference method. Do not use a single thin pool as an unqualified truth source.
6. Persist all inputs and the selected method/version.

If the price is stale, materially divergent or unsupported, downgrade the assessment quality or mark the reference price unavailable. Never silently fall back to a ticker symbol lookup.

## 4. Quote-based recovery

Use Jupiter Swap API V2 in quote-only mode for a sell route into USDC. Request a quote for the exact token amount (converted to raw base units using token decimals). Do not include a taker unless a transaction is specifically required; HAIRCUT must not execute a swap.

Show:

- Output amount.
- Output token and mint.
- Route/provider metadata when returned.
- Price impact when returned.
- Quote timestamp and age.
- Provider status.

The quote is a snapshot. It can change or disappear before a real transaction is submitted. Label it `QUOTE-BASED`, not `LIVE RECOVERY` or `GUARANTEED EXIT`.

## 5. Simulated stress methodology

The first version uses a transparent stress model calibrated by the current quote and CoinGecko pool/liquidity observations. It must not pretend CoinGecko's `reserve_in_usd` field is a directly executable token-side reserve curve.

Inputs may include:

- Reference price and current quote result.
- Aggregate pool reserve-in-USD observation, with a clear warning that it is a provider estimate and may include multiple pools.
- Recent pool trade volume and transaction counts.
- Historical OHLCV volatility or drawdown measures.
- User-specified exogenous price shock.
- User-specified liquidity reduction.
- Sell size relative to an explicitly defined depth proxy.

The additional impact model must be explicit and versioned. A simple initial form may be:

```text
sizeToDepth = MarketValueUSD / max(DepthProxyUSD, minimumDepthUSD)
additionalImpact = min(maxImpact, impactCoefficient * pow(sizeToDepth, impactExponent))
```

The chosen `DepthProxyUSD` definition must be documented and displayed. If total reserve is used as an approximation for depth, do not call it "available sell-side liquidity". Mark it as an estimated pool-depth proxy.

Preferred upgrade path: decode supported Solana AMM pool state or obtain route-level quotes for multiple order sizes, then calibrate the model against those observations. Different AMM designs require different math; do not apply constant-product math indiscriminately to concentrated-liquidity or order-book venues.

## 6. Scenario defaults

Defaults are starting assumptions for the interface, not forecasts. Store them in a methodology config and display them clearly.

| Scenario | Price shock | Liquidity reduction | Purpose |
|---|---:|---:|---|
| Current observation | 0% | 0% | Current quote only |
| Moderate stress | 10% | 25% | Illustrative adverse conditions |
| Severe stress | 25% | 50% | Strong adverse conditions |
| Custom | User-defined | User-defined | User exploration |

A project demo may include these defaults, but must say they are illustrative scenario settings. Do not describe them as historical probabilities.

## 7. Haircut interpretation

The headline haircut should identify its basis, for example:

- `Quote haircut` based on a current route quote.
- `Severe-scenario haircut` based on a simulated case.

Do not show one unlabeled haircut number. Do not compare quote haircut from one token to simulated haircut from another as if they were equivalent.

## 8. Confidence and completeness

Avoid an unexplained 0-100 score. Use qualitative data-quality labels based on published criteria:

- **High completeness:** fresh price, multiple relevant pools, usable recent history, current quote, and no major data conflicts.
- **Medium completeness:** some inputs missing or a limited pool set, but enough to show a clearly caveated assessment.
- **Low completeness:** stale/conflicting inputs, insufficient liquidity observations or no current quote. Show limited output or withhold the aggregate result.

The label communicates input completeness, not probability of recovery.

## 9. Data freshness

Each observation has `observedAt` and `fetchedAt`. A `LIVE DATA` tag means the source observation is within the configured freshness threshold. It does not mean the application is a streaming terminal.

Initial interface policy:

- Price: no older than 60 seconds for current status.
- Pool metrics: no older than 120 seconds.
- Quote: no older than 20 seconds when displayed as current.
- Historical OHLCV: show the candle interval and last candle timestamp.

If an upstream source provides no observation timestamp, use fetched time and identify that limitation.

## 10. Potential debt shortfall

Debt shortfall is only displayed when a user or source has provided an explicit debt amount and the asset recovery scope is comparable to that debt. The formula is:

```text
PotentialShortfall = max(0, DebtUSD - ScenarioRecoveryUSD)
```

Do not imply that this is the final protocol-level deficit. Real debt coverage can include fees, liquidation incentives, other collateral, debt seniority, oracle rules and liquidation mechanics that HAIRCUT may not model.

## 11. Required methodology disclosure

Every assessment page must link to the methodology version and disclose:

- Price source and observation time.
- Quote provider and quote time, if present.
- Pools included/excluded and why.
- Liquidity/depth proxy definition.
- Stress assumptions.
- Additional-impact model parameters.
- Known missing inputs.
- Methodology version.

## 12. Prohibited claims

Do not say:

- "This token is safe collateral."
- "You will recover X dollars."
- "This is an oracle price."
- "This transaction proves the risk model is correct."
- "The protocol will be solvent after liquidation."

Use phrasing such as "estimated recovery under this scenario" and "the report hash is confirmed on Solana".
