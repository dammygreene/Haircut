# Test fixtures

Responses recorded on 2026-12-03 (UTC) from public provider endpoints, used to exercise the
adapters and parsers offline. These are test inputs only. They are never displayed to users as
live data.

Each file states what was trimmed. Nothing else was altered.

- `coingecko/*`: recorded from GeckoTerminal (`api.geckoterminal.com/api/v2`). It uses the same
  JSON:API schema as the CoinGecko Onchain endpoints the adapter targets. Recorded because the
  CoinGecko Pro key is not available in the build sandbox.
  - `sol-top-pools.json`: the first page of SOL pools, trimmed to 3 pools.
  - `pool-8cMg-ohlcv-day.json`: daily candles for a pool that the policy excludes (new, and paired
    against a non-reference token). It is recorded for the exclusion test, not as a depth pool.
- `jupiter/order-sol-to-usdc-1sol.json`: Jupiter Swap V2 `/order` quote-only response for 1 SOL to
  USDC (`lite-api.jup.ag/swap/v2`, same schema as `api.jup.ag/swap/v2`). A recorded quote is valid
  only for its own amount. Tests that need another size use `tests/server/transport.ts`, which
  rescales the recorded route linearly and echoes the requested mints.
- `kamino/reserves-metrics-main-market-partial.json`: the first chunk of the Kamino reserve metrics
  for the main market, trimmed to 8 reserves. Not a complete market snapshot.

Recorded fixtures establish parser and pipeline behaviour. They do not establish that any asset is
currently complete, verified or accepted as collateral.
