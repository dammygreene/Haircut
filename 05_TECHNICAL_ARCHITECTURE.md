# 05. Technical Architecture

## 1. Architecture principles

- Keep the calculation engine pure and independent from React and provider SDKs.
- Put external provider calls behind adapters.
- Persist immutable input snapshots for every saved assessment.
- Keep CoinGecko and Jupiter keys server-side.
- Make scheduled ingestion and user-triggered assessment paths share the same services.
- Do not add microservices unless a concrete constraint requires them.

## 2. Recommended stack

| Layer | Choice | Notes |
|---|---|---|
| Web app | Next.js App Router + TypeScript | Server components for page data; route handlers for API |
| Styling | Tailwind CSS + shadcn/ui | Customise components to the HAIRCUT design system |
| State/data | TanStack Query | Client cache for simulator and refreshable data |
| Forms | React Hook Form + Zod | Validated numeric inputs |
| Charts | Recharts or Lightweight Charts | Prefer simple, legible visualisations |
| Database | PostgreSQL via Supabase | Relational storage and migrations |
| ORM | Drizzle ORM | Typed schema and migrations |
| Calculations | TypeScript domain package | Decimal arithmetic using `decimal.js` |
| Solana | `@solana/web3.js` plus Memo instruction package | Use a single compatible package set and lock versions |
| Wallet | Solana Wallet Adapter or Wallet Standard-compatible kit | Optional user connection only |
| Hosting | Vercel for web, scheduled worker via a Node host/cron | Separate worker from request lifecycle |
| Monitoring | Sentry plus structured logs | Remove secrets and wallet-sensitive data from logs |

Use the current stable package versions when installing. Pin exact versions in the lockfile and test compatibility. Do not copy stale version numbers from this planning document.

## 3. High-level component map

```text
Browser
  └── Next.js UI
      ├── Public pages
      ├── Search / filters / simulator
      └── Read-only API client

Next.js server
  ├── API route handlers
  ├── Application services
  │   ├── AssetRegistryService
  │   ├── MarketDataService
  │   ├── QuoteService
  │   ├── AssessmentService
  │   ├── CollateralEvidenceService
  │   └── AttestationService
  ├── Domain packages
  │   ├── risk-engine
  │   ├── provenance
  │   └── report-canonicalizer
  ├── Provider adapters
  │   ├── CoinGeckoAdapter
  │   ├── JupiterQuoteAdapter
  │   └── SolanaRpcAdapter
  └── PostgreSQL

Scheduled worker
  ├── Refresh curated assets and pools
  ├── Create/update assessment jobs
  ├── Persist source snapshots
  └── Retry provider failures with backoff
```

## 4. Domain boundaries

### Asset Registry

Owns canonical Solana mint identities, metadata, allowlisted assets and collateral-listing evidence. A ticker is never a unique identifier. Use the mint address plus network as the canonical key.

### Market Data

Fetches token metadata, prices, pool details, volume, trades, OHLCV and reserve-in-USD observations from CoinGecko. Normalises provider payloads to internal types and records observation/fetch timestamps.

### Quote Service

Requests a read-only Jupiter quote for a selected sell amount into USDC. It does not sign or execute a transaction. It stores provider response metadata and quote timestamp.

### Risk Engine

Pure deterministic calculations. It receives a typed immutable input bundle and returns market value, quote result, simulated scenario outcomes, assumptions, data quality and methodology version.

### Attestation Service

Canonicalises report content, calculates SHA-256, creates a Memo instruction, signs it using the configured authority key, sends it and confirms it. The signer must be server-side and tightly controlled.

## 5. Assessment lifecycle

1. Resolve the asset mint and collateral status.
2. Fetch CoinGecko token, pool and historical market inputs.
3. Fetch a Jupiter quote for the chosen sell quantity if the asset/output pair is supported.
4. Validate all source values and data freshness.
5. Build a canonical input snapshot.
6. Run the risk engine with a versioned methodology.
7. Persist report, inputs, scenarios, provider metadata and quality flags.
8. Optionally publish a Solana attestation.
9. Render the report with the exact source labels and timestamps.

A quote outage must not block an assessment from showing available live market data and model scenarios, but the quote field must say unavailable.

## 6. Caching and refresh policy

- Cache token metadata for longer than price and pool observations.
- Cache pool and token market observations according to provider plan and endpoint update behaviour.
- Cache quote results briefly and never reuse a quote after its documented/provider-safe freshness window.
- Use stale-while-revalidate only when the UI clearly marks the value stale.
- Deduplicate requests for the same mint and time bucket.
- Respect provider rate limits and retry `429` with exponential backoff and jitter.

Suggested initial freshness policies (tune against observed API behaviour):

| Data | Target freshness for LIVE badge |
|---|---|
| Token price | <= 60 seconds |
| Pool metrics | <= 2 minutes |
| Recent trades | <= 2 minutes |
| OHLCV history | Based on candle close and provider response |
| Collateral evidence | Re-verify on each deployment and at least daily during demo |
| Jupiter quote | <= 20 seconds at render time; otherwise request a new quote |

If an upstream endpoint updates more slowly, display its actual observed time and do not imply it is fresher.

## 7. Failure handling

- CoinGecko unavailable: show last snapshot as `STALE`, include last successful timestamp, disable new quote-dependent calculations if required inputs are missing.
- Jupiter unavailable or route missing: display `Quote unavailable`, never `$0`.
- Solana RPC unavailable: store assessment as published offchain, attestation state `PENDING` or `FAILED`, retry safely.
- Database unavailable: return a clear error and do not report a saved assessment.
- Partial market data: calculate only what the completeness policy permits and expose missing fields.

## 8. Suggested repository structure

```text
src/
  app/
    (public)/
      page.tsx
      leaderboard/page.tsx
      assets/[mint]/page.tsx
      simulator/page.tsx
      methodology/page.tsx
      verify/[assessmentId]/page.tsx
    api/
      leaderboard/route.ts
      assets/[mint]/route.ts
      assessments/route.ts
      assessments/[assessmentId]/route.ts
      assessments/[assessmentId]/attest/route.ts
      verify/[assessmentId]/route.ts
  components/
    layout/
    navigation/
    leaderboard/
    assessment/
    simulator/
    data-status/
    charts/
    ui/
  features/
    assets/
    assessments/
    simulator/
  server/
    services/
    providers/
    db/
    jobs/
  domain/
    risk-engine/
    provenance/
    canonicalization/
  lib/
    env.ts
    format.ts
    validation.ts
  styles/
    globals.css
```

Keep server-only modules out of client imports. Add explicit `server-only` guards where useful.
