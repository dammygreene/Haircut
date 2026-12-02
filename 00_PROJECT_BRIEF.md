# 00. Project Brief

## 1. Overview

**HAIRCUT** is a public collateral intelligence platform for Solana assets. It answers a question that market-cap and spot-price dashboards do not: *how much value could realistically be recovered if a meaningful amount of this asset had to be sold?*

The core experience is a public Haircut Leaderboard. Users can open any supported asset to inspect its market data, pool liquidity, quote-based exit estimate, modeled stress scenarios and optional Solana attestation.

## 2. Problem

A token's displayed market value is not the same as its liquidation value. A large position may be difficult to sell without moving the market. Liquidity can be concentrated in one pool, trading activity can be thin or stale, and available routing can deteriorate quickly during stress.

This creates a mismatch for lending markets, treasury managers, DAO risk committees and traders who use spot price or total liquidity as a shortcut for recoverability.

## 3. Product promise

HAIRCUT makes that mismatch measurable and inspectable. It presents:

- Reference market value for a specified token quantity.
- A current route quote where a supported quote provider returns one.
- Stress scenario estimates that are explicitly labelled as simulated.
- The liquidity, volume, volatility and freshness inputs used by the model.
- A transparent methodology and confidence/data-quality notes.
- A Solana transaction that commits to the exact assessment report hash.

## 4. Primary users

### DeFi protocol and risk teams

Need to review collateral candidates, compare liquidity resilience, and communicate why a proposed collateral factor may be too aggressive.

### DAO and treasury decision-makers

Need a repeatable report they can link in a proposal or risk discussion. They need evidence and timestamps, not a mysterious score.

### Solana traders and token holders

Want to understand whether the value shown in their wallet is likely to survive a sale of a meaningful position.

## 5. Differentiation

HAIRCUT is not another token screener. It is built around the gap between displayed value and recoverable value. Its distinguishing elements are:

1. A public, evidence-backed collateral leaderboard.
2. Size-aware exit analysis rather than a single spot price.
3. Scenario-based stress analysis with visible assumptions.
4. Clear separation of live provider data, quote-based observations and simulated outputs.
5. A verifiable onchain report commitment.

## 6. Primary track and competition positioning

**Primary track:** Trading & Financial Markets.

**Positioning statement:** HAIRCUT is a Solana collateral risk terminal that estimates liquidation recovery and potential debt shortfall under configurable market stress.

Keep the submission focused on numerical accuracy, provenance, meaningful Solana integration and a clear demo. Do not claim protocol adoption, audited status or production risk certification unless those things have actually happened.

## 7. MVP scope

### Must ship

- Public overview with key platform context and methodology summary.
- Haircut Leaderboard with sortable and filterable asset rows.
- Asset detail page with market inputs, quote estimate, stress cases and data timestamps.
- Interactive simulator with quantity, sell-size and scenario controls.
- Collateral registry that distinguishes verified accepted collateral from watchlist assets.
- Data provenance labels and stale-data handling.
- Assessment record stored offchain with a deterministic content hash.
- Solana Memo transaction that commits the report hash.
- Public verification display with transaction signature and explorer link.
- Responsive UI and a robust demo path.

### Nice to have if time remains

- CSV/JSON report export.
- Assessment history for an asset.
- Shareable assessment URL.
- A compact read-only API endpoint for an assessment.

### Not in this submission

- Lending, borrowing or collateral custody.
- Automatic collateral onboarding or protocol parameter changes.
- Executing swaps or moving user funds.
- Agent marketplace or MCP product as a separate entry.
- Subscription, token, points or governance systems.
- Multi-chain expansion.
- Claims that a model output is a guarantee of recoverable value.

## 8. Success criteria

A judge should be able to:

1. Understand the problem within 20 seconds.
2. Find an asset and inspect its assessment without signing in.
3. See where each important number came from.
4. Change a stress parameter and see the result update.
5. Understand the difference between a route quote and a simulated result.
6. Verify that an assessment hash was committed to Solana.

## 9. Product voice

Direct, calm, technical and clear. Avoid hype terms such as "perfect risk score", "guaranteed exit", "oracle-grade" or "risk-free". Prefer specific statements such as "estimated recovery at a 20% market shock".
