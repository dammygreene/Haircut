# HAIRCUT Project Documentation

> **Product:** HAIRCUT  
> **Tagline:** The market tells you what an asset is worth. HAIRCUT tells you what it is worth when everybody needs to sell.  
> **Hackathon:** Long Tail, a CoinGecko API x Superteam Solana hackathon  
> **Primary track:** Trading & Financial Markets  
> **Scope:** One focused, polished submission

## What is in this pack?

| File | Purpose |
|---|---|
| `00_PROJECT_BRIEF.md` | Product vision, problem, users and positioning |
| `01_PRODUCT_REQUIREMENTS.md` | MVP scope, requirements and acceptance criteria |
| `02_UI_UX_SPEC.md` | Navigation, screens, interaction patterns and UX rules |
| `03_VISUAL_DESIGN_SYSTEM.md` | Visual language, typography, colours, spacing and components |
| `04_INFORMATION_ARCHITECTURE.md` | Routes, page hierarchy and key user flows |
| `05_TECHNICAL_ARCHITECTURE.md` | Application architecture, services and stack |
| `06_DATA_MODEL.md` | Database entities and relationships |
| `07_RISK_METHODOLOGY.md` | Definitions, calculations, scenarios and limitations |
| `08_DATA_INTEGRATIONS.md` | CoinGecko, Solana RPC and Jupiter integration plan |
| `09_API_CONTRACTS.md` | Internal API routes and response shapes |
| `10_SOLANA_ATTESTATIONS.md` | Report hashing, Memo instruction and verification |
| `11_SECURITY_PRIVACY.md` | Secrets, wallet handling, abuse controls and privacy |
| `12_TESTING_QA.md` | Unit, integration, data quality and UX test plan |
| `13_DEPLOYMENT_OPERATIONS.md` | Environments, hosting, monitoring and operational checks |
| `14_BUILD_PLAN.md` | Prioritised implementation sequence |
| `15_DEMO_SUBMISSION.md` | Demo narrative, judging story and submission checklist |
| `16_ENVIRONMENT_AND_SETUP.md` | Local setup, environment variables and scripts |
| `17_AGENT_IMPLEMENTATION_GUIDE.md` | Master instructions for an AI coding agent |
| `18_DECISIONS_AND_ASSUMPTIONS.md` | Fixed decisions, assumptions and known limitations |

## Product in one paragraph

HAIRCUT is a Solana collateral intelligence platform. It compares an asset's displayed market value with an estimate of what could be recovered by selling a specified quantity under current and stressed market conditions. Its public leaderboard makes those differences visible. Each assessment explains its inputs, assumptions, confidence and data freshness. A report can be committed to Solana as a signed hash so anyone can later verify that the published report has not changed.

## Build principles

1. **Truth before visual polish.** Never invent data, collateral listings, quote results or onchain confirmations.
2. **Clear provenance.** Every displayed figure has a source, timestamp and classification.
3. **One core engine.** The leaderboard, asset detail page and simulator call the same versioned calculation service.
4. **Simple navigation.** A user should reach the leaderboard or start an assessment in one action.
5. **Explainable risk.** Show the inputs and assumptions behind each result. Do not hide everything behind a proprietary score.
6. **Read-only by default.** Wallet connection is optional and must never be required to explore public assessments.
7. **One competition entry.** Do not split attention into separate consumer, agent or analytics submissions during this build.

## Suggested implementation order

Read `00_PROJECT_BRIEF.md`, `01_PRODUCT_REQUIREMENTS.md`, `02_UI_UX_SPEC.md`, `05_TECHNICAL_ARCHITECTURE.md` and `07_RISK_METHODOLOGY.md` first. Then implement in the order in `14_BUILD_PLAN.md`.

## Important scope boundary

HAIRCUT is a research and risk-analysis tool, not a lending protocol, price oracle, investment adviser or guarantee of liquidation proceeds. A quote is a point-in-time route estimate, and a simulated stress output is a model result. The interface must preserve that distinction everywhere.

## Reference documentation

- [Long Tail hackathon](https://superteam.fun/earn/hackathon/long-tail/)
- [CoinGecko API documentation](https://docs.coingecko.com/)
- [CoinGecko Onchain API overview](https://docs.coingecko.com/reference/onchain-pools-overview)
- [CoinGecko token data by address](https://docs.coingecko.com/reference/token-data-contract-address)
- [CoinGecko top pools by token address](https://docs.coingecko.com/reference/top-pools-contract-address)
- [CoinGecko pool data](https://docs.coingecko.com/reference/pool-address)
- [CoinGecko pool OHLCV](https://docs.coingecko.com/reference/pool-ohlcv-contract-address)
- [CoinGecko pool trades](https://docs.coingecko.com/reference/pool-trades-contract-address)
- [Jupiter Swap API V2](https://developers.jup.ag/docs/swap)
- [Solana transaction structure](https://solana.com/developers/docs/core/transactions/transaction-structure)
- [Solana Memo payments guide](https://solana.com/developers/docs/payments/send-payments/payment-with-memo)
