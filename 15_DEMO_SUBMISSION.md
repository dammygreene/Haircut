# 15. Demo and Hackathon Submission

## 1. Demo objective

Within three minutes, demonstrate that HAIRCUT solves a real financial problem, uses CoinGecko market/onchain data meaningfully, has a real Solana integration and produces explainable numerical outputs.

## 2. Suggested three-minute demo

### 0:00-0:20 - Problem

"A token can be marked at a million dollars and still be impossible to liquidate near that value. HAIRCUT measures the gap between displayed market value and estimated recovery under sell pressure."

### 0:20-0:50 - Leaderboard

Open the public Haircut Leaderboard. Show verified collateral status, current data freshness and the comparison columns. Explain that verified acceptance requires evidence from a lending market, not simply a token listing.

### 0:50-1:35 - Asset detail

Open a real asset. Show the reference value and a current Jupiter quote if available. Point out that the quote is a point-in-time route estimate and has not been executed. Show the CoinGecko pools, volume and timestamps supporting the analysis.

### 1:35-2:10 - Stress simulator

Increase market shock and liquidity reduction. Show how simulated recovery changes. Explain the model inputs and identify which outputs are simulated rather than quoted.

### 2:10-2:40 - Solana verification

Open the attestation panel. Show the Memo transaction, report hash and Explorer link. Explain that Solana verifies the publication commitment, not the economic accuracy of the model.

### 2:40-3:00 - Close

"HAIRCUT gives protocols and users a more realistic view of collateral recoverability, with transparent inputs and a verifiable report." 

## 3. Submission write-up structure

1. One-line product description.
2. Problem and who experiences it.
3. How HAIRCUT works.
4. How CoinGecko API is used in the core data pipeline.
5. What runs on Solana and why.
6. Numerical methodology and limitations.
7. Demo URL and video.
8. Repository and setup instructions.

## 4. Evidence to prepare

- Public deployed app URL.
- Public source repository.
- Short demo video with real data.
- One direct asset assessment URL.
- One Solana Explorer transaction link.
- Screenshots of leaderboard, detail, simulator and verification panel.
- README with setup steps.
- API attribution.
- Test output for risk-engine unit tests.

## 5. Judging narrative

### Originality

The product focuses on collateral recoverability under liquidation pressure rather than another price dashboard or generic token scanner.

### Technical execution

A deterministic, versioned risk engine consumes normalized provider data and quote observations. The result is persisted as an immutable report and committed to Solana.

### Usefulness

Protocol risk teams, DAOs and users can inspect a more realistic liquidation picture before relying on a displayed token valuation.

### Design

The leaderboard is public and immediately useful. The asset report prioritises the central answer, then lets technical users inspect assumptions and data.

## 6. Do not say in the demo

- "This is the true liquidation value."
- "The route quote guarantees execution."
- "All listed assets are accepted as collateral."
- "Solana validates the result."
- "Our risk score predicts a liquidation event."

Say instead:

- "This is the provider's current route quote for the specified size."
- "This scenario is modelled from the displayed assumptions."
- "This asset is marked as accepted collateral because the listing is backed by the evidence shown."
- "The report digest is committed and verified on Solana."

## 7. Final checklist

- [ ] Correct track selected: Trading & Financial Markets.
- [ ] Submission complies with current official rules and deadline.
- [ ] CoinGecko API is visibly and meaningfully integrated.
- [ ] Solana integration is functional and verifiable.
- [ ] The product is deployed and publicly accessible.
- [ ] The demo shows real provider data.
- [ ] Every simulated example is labelled.
- [ ] No unsupported collateral acceptance claim.
- [ ] Repository has no secrets.
- [ ] Video and project description match the deployed product.
