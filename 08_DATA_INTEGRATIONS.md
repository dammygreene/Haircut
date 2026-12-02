# 08. Data Integrations

## 1. CoinGecko API

CoinGecko is the core market-data provider and must be visibly credited in the product and submission materials. Keep all API calls on the server.

### Recommended endpoints for the MVP

| Purpose | Endpoint pattern | Use |
|---|---|---|
| Token data | `GET /api/v3/onchain/networks/{network}/tokens/{address}` | Name, symbol, decimals, price, FDV, reserve and top-pool relationships |
| Token top pools | `GET /api/v3/onchain/networks/{network}/tokens/{token_address}/pools` | Pool list and pool market metrics |
| Specific pool | `GET /api/v3/onchain/networks/{network}/pools/{address}` | Detailed pool metadata and observations |
| Onchain token price | `GET /api/v3/onchain/simple/networks/{network}/token_price/{addresses}` | Price and market/reserve fields for mint addresses |
| Pool OHLCV | `GET /api/v3/onchain/networks/{network}/pools/{pool_address}/ohlcv/{timeframe}` | Historical pool price/volume series |
| Pool trades | `GET /api/v3/onchain/networks/{network}/pools/{pool_address}/trades` | Recent trade activity and timestamps |
| Liquidity events | `GET /api/v3/onchain/networks/{network}/pools/{pool_address}/liquidity_events` | Where plan/access and endpoint support allow |
| Coin markets (optional) | `GET /api/v3/coins/markets` | Broad market-cap and volume context for listed CoinGecko IDs |

Use the `solana` network identifier for Solana GeckoTerminal endpoints. Confirm endpoint availability on the exact Analyst API access granted to the hackathon. Do not assume every endpoint/parameter is included in every plan.

### Authentication

For the Pro API host, use `https://pro-api.coingecko.com` and the `x-cg-pro-api-key` header. Keep the key in a server environment variable. The Demo API uses a different base URL/key convention. Do not mix host and key types.

### Data normalisation

Create an adapter that converts provider responses into internal types:

```ts
export type ProviderObservation<T> = {
  value: T;
  provider: "coingecko" | "jupiter" | "solana_rpc";
  endpoint: string;
  observedAt: string | null;
  fetchedAt: string;
  freshness: "fresh" | "stale" | "unknown";
  rawReference?: string;
};
```

Normalise numeric strings to decimal values in the domain layer. Preserve original provider strings in the raw snapshot when needed to reproduce a report.

### CoinGecko source notes

- `reserve_in_usd` is a pool reserve estimate in USD. It is not necessarily the exact amount of sell-side liquidity available for a given order.
- OHLCV rows contain timestamp, open, high, low, close and volume.
- Pool trades expose trade timestamps, token amounts, prices, volume and provider anomaly flags where available.
- Token data may expose total reserve in USD and relationships to top pools.
- Never treat missing market cap or reserve values as zero.

## 2. Jupiter Swap API V2

Use a quote-only request to estimate a sell of the requested token amount into the selected output mint (USDC initially).

- Base URL: `https://api.jup.ag/swap/v2`
- Endpoint: `GET /order`
- Required parameters for quote: `inputMint`, `outputMint`, `amount` in raw token units. For the quote-only path, omit `taker` so no transaction is assembled.
- Production requests should use the API key header required by the current Jupiter developer plan.
- Do not call `/execute` or request a transaction for HAIRCUT assessments.

Record all returned quote fields required to explain route, output amount, fees and price impact. Provider API changes must be isolated in `JupiterQuoteAdapter`.

A quote is not a completed sale and may not be available for every asset. Do not convert quote failure into zero recovery.

## 3. Solana RPC

Use RPC to:

- Publish Memo transactions from the HAIRCUT authority.
- Confirm a transaction and fetch its memo instruction/logs.
- Optionally verify asset mint metadata/account existence where required.

Use a reliable RPC endpoint. Configure separate endpoints for local/devnet testing and mainnet-beta use. Avoid querying large account histories through public RPC in a request path.

## 4. Collateral evidence

Collateral acceptance must be source-backed. Create a small curated registry for the hackathon. Every accepted listing requires:

- Protocol and market name.
- Asset mint.
- Official documentation URL or onchain market/config address.
- Date checked.
- Status and reviewer note.

A token's presence in a DEX pool, a high market cap or a CoinGecko listing is not proof that a lending market accepts it.

## 5. Provider abstraction

```ts
interface MarketDataProvider {
  getToken(network: string, mint: string): Promise<TokenMarketData>;
  getPools(network: string, mint: string): Promise<PoolMarketData[]>;
  getPool(network: string, poolAddress: string): Promise<PoolMarketData>;
  getPoolOhlcv(network: string, poolAddress: string, timeframe: string): Promise<OhlcvPoint[]>;
  getPoolTrades(network: string, poolAddress: string): Promise<Trade[]>;
}

interface QuoteProvider {
  getSellQuote(inputMint: string, outputMint: string, rawAmount: string): Promise<SellQuoteResult>;
}
```

Use mocks in tests. The risk engine must not import the CoinGecko or Jupiter SDK directly.

## 6. Retry and rate-limit behaviour

- Retry transient network failures and 5xx with exponential backoff and jitter.
- Respect `429` responses and provider retry guidance.
- Do not retry authentication/permission errors indefinitely.
- Cache metadata and historical bars; keep quote cache short-lived.
- Batch requests where supported and keep an internal request budget.
- Emit metrics for endpoint latency, error rate, rate-limit responses and cache hit ratio.

## 7. Attribution

Add a visible footer note such as: "Market and onchain data powered by CoinGecko API." Follow CoinGecko API terms for branding, attribution, storage and redistribution. Confirm the rules for hackathon-granted Analyst access before public launch.
