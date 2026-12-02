# 18. Decisions and Assumptions

This file is the source of truth for decisions that should not be silently changed during implementation.

## 1. Locked decisions

| Area | Decision |
|---|---|
| Submission count | One submission only |
| Primary track | Trading & Financial Markets |
| Product identity | Standalone public DeFi collateral intelligence platform |
| Initial audience | Institutional risk users and everyday Solana users, with progressive disclosure |
| Core feature | Haircut Leaderboard and asset assessment |
| Network | Solana only for MVP |
| Market-data provider | CoinGecko API, especially Onchain endpoints |
| Quote provider | Jupiter Swap API V2 quote-only path |
| Output asset | USDC initially |
| Onchain commitment | Solana Memo instruction containing assessment ID and SHA-256 digest |
| Full report storage | Offchain PostgreSQL |
| Wallet connection | Optional and not needed for public browsing |
| User funds | Never moved by HAIRCUT |
| UI navigation | Overview, Leaderboard, Simulator, Methodology |

## 2. Assumptions to validate during implementation

- Hackathon-granted CoinGecko Analyst API access is active and permits the exact endpoints needed for the demo.
- CoinGecko Onchain API supports the chosen Solana network and selected pool/token records.
- Jupiter route quotes are available for the selected mints and sizes.
- A curated list of Solana lending markets can be checked for accepted collateral using public official configuration or documentation.
- Solana RPC can confirm Memo transactions within the demo window.

If an assumption fails, keep the architecture but show a truthful fallback state. Do not invent provider output.

## 3. Known limitations

- CoinGecko's pool `reserve_in_usd` is a reported pool reserve estimate, not the precise amount available to sell on one side of a pool.
- A Jupiter quote is not an executed transaction and may change before execution.
- Stress scenarios are modeled, not forecasts or oracle prices.
- A verified Memo proves the report digest was published by the authority, not the correctness of the report's economic assumptions.
- Collateral acceptance is protocol-specific and can change. Evidence needs a checked-at time.
- A token may be analysed even when it is not verified accepted collateral, but it must be marked Watchlist or Not verified.

## 4. Scope exclusions

Do not add these unless the hackathon judges' explicit requirements demand them and there is time after the core experience is complete:

- Multi-chain support.
- User accounts and saved portfolios.
- Transaction execution.
- Lending protocol integration that changes parameters.
- AI chatbot.
- Autonomous trading agent.
- Token launch or tokenomics.
- DAO governance.
- Subscription payments.
- Social feed or notification marketplace.

## 5. Change-control rule

If a locked decision must change, update this file and the affected specification before implementation. The risk methodology and report canonicalisation versions must be incremented when their outputs or hash structure change.
