# 14. Build Plan

## Priority principle

The leaderboard and one fully explainable assessment are the centre of the submission. Build that vertical slice before adding secondary features.

## Phase 0: project foundation

- Create Next.js TypeScript project.
- Install styling and component library.
- Add linting, formatting, type checking and tests.
- Configure environment validation.
- Create database and migration system.
- Establish dark design tokens and app shell.

**Done when:** app starts locally, navigation shell works at desktop/mobile widths, migration runs and CI checks pass.

## Phase 1: real asset data

- Implement CoinGecko server adapter.
- Fetch one Solana token by mint.
- Fetch top pools and selected pool details.
- Fetch OHLCV and recent trade history.
- Normalise data and persist snapshots.
- Build curated asset registry and collateral evidence fields.

**Done when:** the product can display real provider-sourced token and pool data with timestamps and source labels.

## Phase 2: risk engine

- Implement decimal-safe market value calculation.
- Add Jupiter quote-only adapter.
- Implement quote-based recovery and haircut.
- Implement moderate/severe simulated scenarios.
- Add data-quality gates and methodology version.
- Write unit tests before UI integration.

**Done when:** a fixed input set always produces a reproducible result and missing data never creates false zeroes.

## Phase 3: core user experience

- Build overview.
- Build leaderboard with filters/search/sort.
- Build asset detail.
- Build simulator.
- Build methodology page.
- Add responsive mobile navigation.
- Add clear states for loading, empty, stale, unavailable and error.

**Done when:** a visitor can move from overview to asset assessment and understand the result without documentation.

## Phase 4: persistence and attestation

- Persist immutable assessment reports.
- Implement canonical JSON function and SHA-256 digest.
- Publish a Memo transaction on devnet.
- Fetch and parse transaction to verify memo.
- Add public verification panel.
- Add retry/idempotency protections.

**Done when:** report hash can be recomputed offchain and confirmed against a Solana transaction.

## Phase 5: polish and submission

- Replace all placeholder data.
- Verify collateral evidence and links.
- Check all data labels and timestamps.
- Run test matrix and mobile QA.
- Optimise slow endpoints and caching.
- Prepare demo account-free routes.
- Record demo video and submission write-up.

**Done when:** no critical flow depends on a manual intervention and the demo can be repeated from a clean browser.

## What to cut first if time is tight

1. Advanced historical replay UI.
2. CSV export.
3. Long-term assessment history charts.
4. Custom user-saved scenarios.
5. Broad asset coverage.

Do not cut calculation tests, provenance labels, collateral evidence or Solana verification. A smaller accurate product is better than a large but untrustworthy one.
