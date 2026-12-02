# 06. Data Model

Use PostgreSQL. Store raw provider payloads selectively for reproducibility, but avoid retaining unnecessary personal data. All monetary and token quantities should use high-precision decimal strings or database `NUMERIC`, not JavaScript floating-point values at persistence boundaries.

## 1. Tables

### `assets`

| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | Internal ID |
| `network` | TEXT | `solana` for MVP |
| `mint_address` | TEXT UNIQUE | Canonical token mint |
| `name` | TEXT | Display name |
| `symbol` | TEXT | Display symbol, not unique |
| `decimals` | SMALLINT | Token decimals |
| `image_url` | TEXT NULL | Provider metadata; validate URL |
| `coingecko_coin_id` | TEXT NULL | Optional CoinGecko ID |
| `metadata_source` | TEXT | Provider/source label |
| `metadata_observed_at` | TIMESTAMPTZ NULL | Source time when provided |
| `created_at` | TIMESTAMPTZ | Internal creation time |
| `updated_at` | TIMESTAMPTZ | Internal update time |

Unique key: `(network, mint_address)`.

### `collateral_listings`

| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `asset_id` | UUID FK | Asset |
| `protocol_name` | TEXT | Lending protocol or market |
| `market_id` | TEXT NULL | Onchain market/account reference |
| `status` | TEXT | Verified accepted, watchlist, not verified, disabled |
| `evidence_url` | TEXT NULL | Official source URL |
| `evidence_reference` | TEXT NULL | Program account / config key |
| `evidence_type` | TEXT | Official docs, onchain config, manual review |
| `verified_at` | TIMESTAMPTZ NULL | Evidence check time |
| `review_note` | TEXT NULL | Short factual note |
| `created_at` | TIMESTAMPTZ | |
| `updated_at` | TIMESTAMPTZ | |

Do not create a `VERIFIED_ACCEPTED` row without a source reference that can be checked.

### `pool_snapshots`

| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `asset_id` | UUID FK | |
| `pool_address` | TEXT | Solana pool address |
| `dex_id` | TEXT NULL | CoinGecko DEX identifier |
| `pool_name` | TEXT NULL | Display value |
| `token_price_usd` | NUMERIC NULL | Provider observation |
| `reserve_in_usd` | NUMERIC NULL | Provider pool reserve estimate |
| `volume_5m_usd` | NUMERIC NULL | |
| `volume_1h_usd` | NUMERIC NULL | |
| `volume_24h_usd` | NUMERIC NULL | |
| `transactions_24h` | INTEGER NULL | |
| `observed_at` | TIMESTAMPTZ NULL | Source timestamp if exposed |
| `fetched_at` | TIMESTAMPTZ | HAIRCUT fetch time |
| `raw_payload` | JSONB NULL | Keep only fields required for audit/debug |

Unique/index strategy: index `(asset_id, fetched_at DESC)` and `(pool_address, fetched_at DESC)`.

### `market_snapshots`

Stores normalized token price, market cap, FDV, total reserve in USD, 24h volume and source timestamps. Use numeric fields and `source`/`provider` columns. Index by `(asset_id, fetched_at DESC)`.

### `assessments`

| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | Public ID can be a separate opaque short ID |
| `asset_id` | UUID FK | |
| `status` | TEXT | Draft, complete, incomplete, failed |
| `assessment_quantity` | NUMERIC | Raw token quantity in human units |
| `output_mint` | TEXT | USDC mint initially |
| `reference_price_usd` | NUMERIC NULL | Source-derived price |
| `market_value_usd` | NUMERIC NULL | Quantity x reference price |
| `quote_output_amount` | NUMERIC NULL | Output token amount |
| `quote_output_usd` | NUMERIC NULL | Converted value, if valid |
| `quote_provider` | TEXT NULL | Jupiter |
| `quote_observed_at` | TIMESTAMPTZ NULL | |
| `methodology_version` | TEXT | Immutable version e.g. `0.1.0` |
| `input_snapshot` | JSONB | Canonical calculation inputs |
| `result_snapshot` | JSONB | Results and assumptions |
| `data_quality` | JSONB | Freshness and completeness flags |
| `report_hash` | TEXT NULL | SHA-256 hex digest |
| `created_at` | TIMESTAMPTZ | |

Index by `(asset_id, created_at DESC)`. Never update a completed report's input/result snapshot in place. Create a new assessment version instead.

### `assessment_scenarios`

| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `assessment_id` | UUID FK | |
| `scenario_key` | TEXT | Standard, moderate, severe, custom |
| `price_shock_pct` | NUMERIC | |
| `liquidity_reduction_pct` | NUMERIC | |
| `additional_impact_pct` | NUMERIC NULL | Model estimate |
| `recovery_usd` | NUMERIC NULL | |
| `recovery_pct` | NUMERIC NULL | |
| `haircut_pct` | NUMERIC NULL | |
| `debt_shortfall_usd` | NUMERIC NULL | Only if debt provided |
| `label` | TEXT | Must be `SIMULATED` unless exact quote |
| `assumptions` | JSONB | |

### `attestations`

| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `assessment_id` | UUID FK UNIQUE | Report committed |
| `cluster` | TEXT | Mainnet-beta for public demo, devnet for tests |
| `authority_pubkey` | TEXT | Public key only |
| `memo_payload` | TEXT | Compact memo string |
| `transaction_signature` | TEXT NULL | |
| `slot` | BIGINT NULL | |
| `confirmed_at` | TIMESTAMPTZ NULL | |
| `status` | TEXT | Pending, confirmed, failed |
| `verification_checked_at` | TIMESTAMPTZ NULL | |
| `error_code` | TEXT NULL | Safe diagnostic |

## 2. Relationships

```text
assets 1 ── N collateral_listings
assets 1 ── N market_snapshots
assets 1 ── N pool_snapshots
assets 1 ── N assessments
assessments 1 ── N assessment_scenarios
assessments 1 ── 0..1 attestations
```

## 3. Data handling rules

- Use mint address as the asset identity. Symbols are not unique.
- Use database `NUMERIC` for prices and quantities. Convert to strings in API responses.
- Store both observed time and fetched time.
- Completed assessments are immutable. Changes require a new assessment.
- Save provider name and endpoint family for every material source observation.
- Keep source payload fields required to reproduce or audit the output; avoid storing unrelated user data.
- Use migrations. Do not rely on automatic production schema mutation.
