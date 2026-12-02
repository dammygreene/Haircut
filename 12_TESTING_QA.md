# 12. Testing and Quality Assurance

## 1. Testing goals

The highest-risk failure is not a broken animation. It is a plausible-looking but incorrect recovery estimate. Prioritise numerical correctness, data provenance and safe failure behaviour.

## 2. Unit tests

### Risk engine

Test:

- Market value calculation.
- Quote recovery conversion.
- Quote haircut calculation.
- Scenario shock composition.
- Additional-impact model boundaries.
- Debt shortfall floor at zero.
- Zero/negative quantity rejection.
- Missing or stale price handling.
- Decimal precision and rounding.
- Deterministic output for fixed inputs and methodology version.

Include edge cases:

- Very small token quantity.
- Very large token quantity.
- Token with 0, 6, 8 or 9 decimals.
- Quote output equal to zero or absent.
- Reference price missing.
- Reserve or volume missing.
- 100% shock or liquidity reduction.
- Pool price outlier.

### Canonicalisation

- Key order does not alter digest.
- Decimal string normalisation is stable.
- Timestamp timezone normalisation is stable.
- UI-only fields do not affect digest.
- Any material report change changes digest.

## 3. Integration tests

- CoinGecko adapter parses known fixtures for Solana token, pools, OHLCV and trades.
- Adapter handles `401`, `403`, `429`, `500` and timeout.
- Jupiter quote adapter handles successful route, no route, stale quote and provider outage.
- Solana memo publisher confirms a devnet transaction.
- Verification service detects wrong memo, wrong assessment ID, wrong hash and unconfirmed transaction.
- Database migrations create expected constraints and indexes.

Use mocked fixtures for repeatability. Keep at least one optional smoke test against live provider APIs, gated by environment keys.

## 4. End-to-end tests

1. Open overview without wallet connection.
2. Search for a known mint.
3. Open asset detail.
4. Inspect quote and source timestamps.
5. Change stress values and run simulation.
6. Save assessment.
7. Publish devnet attestation.
8. Verify memo and digest.
9. Test mobile viewport navigation.
10. Test empty, stale, provider-down and not-found states.

## 5. Data-quality tests

- Mint address belongs to Solana and metadata matches the asset.
- Pool relationships reference the correct token.
- Token prices from pools do not diverge beyond configured threshold without a warning.
- No stale observation receives a `LIVE DATA` label.
- A quote result is not labelled `SIMULATED`.
- A model result is not labelled `QUOTE-BASED`.
- An asset without verified collateral evidence cannot appear as verified accepted collateral.
- A leaderboard row cannot mix methodology versions without displaying the version.

## 6. Visual QA

Check at minimum:

- 1440 px desktop.
- 1024 px tablet/compact laptop.
- 390 px mobile.
- 320 px narrow mobile.

Check keyboard navigation, focus states, chart labels, numeric alignment, long mint addresses, empty filters, loading skeletons and error messages.

## 7. Performance checks

- Leaderboard first page renders without fetching every asset's full history.
- Use server-side caching and pagination.
- Avoid serial API calls when provider requests can safely run in parallel.
- Avoid a full app re-render on every slider tick.
- Set maximum scenario count and maximum input quantity.
- Ensure one slow quote provider does not block the whole page.

## 8. Release gate

Do not submit until:

- All risk-engine tests pass.
- No secrets are in the repository or client bundle.
- At least one full end-to-end path works.
- At least one real CoinGecko Solana asset is fetched from the API.
- At least one current Jupiter quote is demonstrated, or the UI honestly shows quote unavailable.
- At least one devnet or mainnet attestation is verified end to end.
- UI labels distinguish live, quote-based, simulated and onchain-verified states.
- The demo never depends on a hidden manual database edit.
