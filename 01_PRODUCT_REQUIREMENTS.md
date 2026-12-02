# 01. Product Requirements

## 1. Product goals

- Show the gap between reference market value and estimated sell-side recovery.
- Make risk assessments reproducible and explainable.
- Use CoinGecko API as a core market-data source.
- Use Solana for a meaningful, independently verifiable assessment commitment.
- Keep the product understandable to both professional and everyday users.

## 2. Functional requirements

### FR-01: Public overview

The overview page must explain the product in one sentence and show a small set of platform metrics only when they can be computed from persisted, current records. Never use placeholder counts in a production build.

**Acceptance:** no made-up stats; the page links directly to the Leaderboard and explains the labels used for data provenance.

### FR-02: Haircut Leaderboard

The leaderboard must show asset name/symbol, accepted-collateral status, reference price, quote-based recovery ratio when available, severe-stress recovery ratio when available, data freshness and assessment status.

Users can search by name, symbol or mint address and filter by collateral status and data quality. Sorting must be explicit and deterministic.

**Acceptance:** a row opens the correct assessment page; unknown collateral status is shown as "Not verified" rather than inferred.

### FR-03: Asset detail

The detail page must show:

- Token name, symbol, mint address and token metadata source.
- Whether the asset is verified as accepted collateral, with protocol/market evidence.
- Market value for the assessment quantity.
- Current route quote if returned by the quote provider.
- Recovery under standard, moderate and severe scenarios.
- Potential debt shortfall only when a debt amount is provided.
- Pool, trading-volume and historical data inputs.
- Data labels, timestamps and methodology version.
- Attestation state and Solana Explorer link where available.

### FR-04: Stress simulator

Inputs:

- Token quantity to sell.
- Reference output asset, initially USDC.
- Market-price shock percentage.
- Liquidity reduction percentage.
- Optional debt amount.
- Optional custom scenario name.

The user can reset to defaults and see the changed assumptions and result. All custom results are labelled `SIMULATED` unless a fresh provider quote is being shown separately.

**Acceptance:** invalid, negative, infinite or excessively large values are rejected with helpful messages; the UI does not display a result for incomplete inputs.

### FR-05: Collateral registry

Every asset must have one of these statuses:

- `VERIFIED_ACCEPTED`: a current supported-market source confirms it is accepted collateral.
- `WATCHLIST`: useful to analyse but not proven to be accepted collateral.
- `NOT_VERIFIED`: status cannot be established.
- `DELISTED_OR_DISABLED`: source evidence says the market no longer accepts it.

Record the protocol/market, evidence URL or onchain account reference, verification timestamp and reviewer/source method.

**Acceptance:** leaderboard defaults to verified collateral only, with an explicit toggle to include watchlist assets.

### FR-06: Solana attestation

An assessment can be published by an HAIRCUT authority key as a Memo instruction containing a compact report identifier and SHA-256 digest. The full report remains offchain.

**Acceptance:** after confirmation, the detail page shows the transaction signature, cluster, confirmed slot/time where available, memo payload and verification state. Failed or pending transactions must not be marked verified.

### FR-07: Data provenance

Every metric must expose source, observation time, fetch time and freshness status. The interface uses:

- `LIVE DATA`: fetched provider observation, not a claim of instantaneous streaming.
- `QUOTE-BASED`: point-in-time route quote from a quote provider. Not an executed trade.
- `SIMULATED`: model output based on declared scenario assumptions.
- `ONCHAIN VERIFIED`: report digest confirmed in a Solana transaction.

### FR-08: API

Provide read-only JSON endpoints for the leaderboard and individual assessments. Keep API access public for the hackathon demo, with conservative rate limits.

### FR-09: Responsive navigation

The application must work on narrow mobile screens without horizontal page scrolling. The primary navigation must remain shallow and consistent.

## 3. Non-functional requirements

- API keys and signer secrets never reach the browser bundle.
- Data failures must degrade gracefully. Never substitute stale values without marking them stale.
- Core calculation functions must be deterministic for fixed inputs and methodology version.
- Every assessment stores an immutable input snapshot and the methodology version used.
- All displayed timestamps use a consistent timezone and clearly indicate UTC where appropriate.
- Basic accessibility: keyboard navigation, visible focus, labels, adequate contrast and non-colour-only status indicators.
- Initial public pages should render useful content with loading and error states, not blank canvases.

## 4. MVP acceptance checklist

- [ ] A visitor can browse without connecting a wallet.
- [ ] Leaderboard assets are real and mapped to valid Solana mint addresses.
- [ ] Verified collateral claims have recorded evidence.
- [ ] Every displayed figure is labelled and timestamped.
- [ ] The simulator uses the same calculation library as stored assessments.
- [ ] Current quote failure is represented as unavailable, not zero.
- [ ] Stress estimates are clearly marked as simulated.
- [ ] An assessment's canonical JSON hash can be recomputed.
- [ ] Solana Memo record can be fetched and compared with the stored hash.
- [ ] Mobile and desktop flows have been checked.
- [ ] Demo data, if used, is explicitly labelled as demo/simulated.
