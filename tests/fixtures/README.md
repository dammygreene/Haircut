# Test fixtures

Responses recorded on 2026-12-03 (UTC) from public provider endpoints, used to exercise the
adapters and parsers offline. They are trimmed (fewer pools, candles and trades) but otherwise
unmodified.

- `coingecko/*`: GeckoTerminal public API (`api.geckoterminal.com/api/v2`). It uses the same
  JSON:API schema as the CoinGecko Onchain endpoints the adapter targets. These were recorded
  because the CoinGecko Pro key is not available in the build sandbox.
- `jupiter/order-sol-to-usdc-1sol.json`: Jupiter Swap V2 `/order` quote-only response
  (`lite-api.jup.ag/swap/v2`, same schema as `api.jup.ag/swap/v2`).

These fixtures are test inputs only. They are never displayed to users as live data.
