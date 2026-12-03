# Test fixtures

Responses copied from public provider endpoints on 2026-12-03 (UTC), used to exercise the adapters
and parsers offline. These are test inputs only. They are never displayed to users as live data,
and the application labels any assessment built from them as RECORDED.

## What these files are, and are not

- They are hand transcriptions, not raw HTTP captures. No raw response bytes were retained, so the
  files are not guaranteed to be byte-identical to what a provider returned.
- Where a file is trimmed, the trimming is stated below or in `manifest.json`. Files whose trimming
  status was not recorded say so in the manifest rather than claiming they are complete.
- `manifest.json` pins the SHA-256 of every file. `tests/fixtures/fixtures.test.ts` fails if a file
  changes without a manifest update, if a file is missing from the manifest, or if a file no longer
  parses with the adapter schema it feeds.

## Sources

- `coingecko/*`: recorded from GeckoTerminal (`api.geckoterminal.com/api/v2`). It uses the same
  JSON:API schema as the CoinGecko Onchain endpoints the adapter targets. Recorded because the
  CoinGecko Pro key is not available in the build sandbox.
  - `sol-top-pools.json`: the first page of SOL pools. The file contains 3 pools (checked by count). The original page size is not recorded.
  - `pool-8cMg-ohlcv-day.json`: daily candles for a pool the policy excludes (new, and paired against
    a non-reference token). Recorded for the exclusion test, not as a depth pool.
- `jupiter/order-sol-to-usdc-1sol.json`: Jupiter Swap V2 `/order` quote-only response for 1 SOL to
  USDC (`lite-api.jup.ag/swap/v2`, same schema as `api.jup.ag/swap/v2`). A recorded quote is valid only
  for its own amount. Tests that need another size use `tests/server/transport.ts`, which rescales the
  recorded route linearly and echoes the requested mints.
- `kamino/reserves-metrics-main-market-partial.json`: the first chunk of the Kamino reserve metrics for
  the main market, containing 8 reserves (checked by count). Not a complete market snapshot. See `kamino/README.md`.

Recorded fixtures establish parser and pipeline behaviour. They do not establish that any asset is
currently complete, verified or accepted as collateral.
