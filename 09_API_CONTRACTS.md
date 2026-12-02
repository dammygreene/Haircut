# 09. Internal API Contracts

All API responses use JSON. All monetary and token quantities are serialized as decimal strings to avoid floating-point precision loss. Timestamps are ISO-8601 UTC strings.

## 1. `GET /api/leaderboard`

Query parameters:

- `status`: `verified` (default), `watchlist`, `all`.
- `sort`: `severe_haircut_desc`, `quote_recovery_asc`, `liquidity_desc`, `updated_desc`.
- `search`: optional name, symbol or mint fragment.
- `limit`: default 25, max 100.
- `cursor`: optional pagination cursor.

Example response:

```json
{
  "data": [
    {
      "mint": "<solana-mint>",
      "name": "Example Asset",
      "symbol": "EXAMPLE",
      "collateralStatus": "VERIFIED_ACCEPTED",
      "marketValueUsd": "125000.00",
      "quoteRecoveryUsd": "118500.00",
      "quoteRecoveryLabel": "QUOTE-BASED",
      "severeRecoveryUsd": "83000.00",
      "severeRecoveryLabel": "SIMULATED",
      "severeHaircutPct": "33.60",
      "dataFreshness": "FRESH",
      "assessmentId": "<assessment-id>",
      "assessedAt": "2026-12-02T12:00:00Z"
    }
  ],
  "page": { "nextCursor": null },
  "meta": { "network": "solana", "methodologyVersion": "0.1.0" }
}
```

The values above are schema examples, not live token data. Never seed production UI with these literal sample values.

## 2. `GET /api/assets/:mint`

Returns asset metadata, collateral listings/evidence and the latest available assessment summary.

`404` if mint is unknown. `200` with `assessment: null` if the asset is known but has not been assessed.

## 3. `GET /api/assets/:mint/assessment`

Query:

- `quantity` required, human-readable token quantity.
- `outputMint` optional, defaults to configured USDC mint.
- `includeQuote` optional, default true.

This endpoint may request fresh provider data and a quote. Apply rate limits. For expensive or repeated assessments, prefer `POST /api/assessments` and persist the result.

## 4. `POST /api/assessments`

Request:

```json
{
  "mint": "<solana-mint>",
  "quantity": "100000",
  "outputMint": "<usdc-mint>",
  "debtUsd": "50000",
  "scenarios": [
    { "key": "moderate", "priceShockPct": "10", "liquidityReductionPct": "25" },
    { "key": "severe", "priceShockPct": "25", "liquidityReductionPct": "50" }
  ],
  "publishAttestation": false
}
```

Validation:

- Mint must be valid base58 and a known/allowed Solana mint.
- Quantity must be a positive decimal within configured limits.
- Scenario inputs must be inside allowed bounds.
- Debt is optional and must be non-negative.
- The request must not accept arbitrary provider URLs or callback URLs.

Response: `201` with `assessmentId`, result snapshot, `dataQuality`, `methodologyVersion` and attestation status if requested.

## 5. `GET /api/assessments/:id`

Returns immutable report data, source list, scenario results, methodology version and optional attestation.

## 6. `POST /api/assessments/:id/attest`

Creates an attestation for an existing complete assessment. The request body must not contain a report body or arbitrary memo string. The server loads the canonical report, recomputes its digest, constructs the memo, then submits it.

Response states:

- `202`: pending confirmation.
- `200`: already confirmed or newly confirmed.
- `409`: report already attested with a conflicting state.
- `422`: assessment is incomplete or not eligible.
- `503`: signer/RPC is unavailable.

## 7. `GET /api/verify/:id`

Returns:

- Stored report hash.
- Recomputed report hash.
- Memo payload found onchain.
- Transaction signature and cluster.
- Confirmation status.
- `verified: true|false`.

`verified` is true only when the RPC-confirmed transaction includes the expected memo digest and the stored report recomputes to the same digest.

## 8. Error format

```json
{
  "error": {
    "code": "QUOTE_UNAVAILABLE",
    "message": "A current route quote is not available for this amount.",
    "retryable": true
  }
}
```

Do not return raw provider stack traces or API keys. Error codes should be stable and documented.

## 9. API security

- Apply per-IP and per-route limits.
- Limit quantity size and input length.
- Validate Solana mint format and output mint allowlist.
- Do not allow arbitrary URLs, RPC endpoints or program IDs from callers.
- Keep expensive data fetching on the server and deduplicate concurrent requests.
