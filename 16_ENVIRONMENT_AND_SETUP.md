# 16. Environment and Local Setup

## 1. Prerequisites

- Node.js current LTS.
- npm, pnpm or another single package manager. Use one consistently.
- PostgreSQL or Supabase development project.
- CoinGecko Analyst API key granted for the hackathon.
- Jupiter API key if needed for the selected Swap API V2 usage tier.
- Solana devnet RPC URL.
- Optional Solana mainnet-beta RPC URL for later release.

## 2. Suggested environment variables

Create `.env.local` and keep it out of version control.

```dotenv
# Application
NEXT_PUBLIC_APP_URL=http://localhost:3000
APP_ENV=local

# Database
DATABASE_URL=

# CoinGecko Pro / Analyst access
COINGECKO_API_BASE_URL=https://pro-api.coingecko.com/api/v3
COINGECKO_API_KEY=

# Jupiter Swap API V2
JUPITER_API_BASE_URL=https://api.jup.ag/swap/v2
JUPITER_API_KEY=

# Solana
SOLANA_CLUSTER=devnet
SOLANA_RPC_URL=https://api.devnet.solana.com
SOLANA_EXPLORER_BASE_URL=https://explorer.solana.com

# Attestation publisher
HAIRCUT_PUBLISHER_SECRET_KEY=
HAIRCUT_PUBLISHER_PUBLIC_KEY=

# App security
CRON_SECRET=
RATE_LIMIT_SALT=
```

The publisher secret should be stored in a secure secret manager in deployed environments. The environment variable name is illustrative; a managed signing service is preferable where available.

## 3. Install and run

Exact scripts depend on the scaffold, but the repository should provide:

```bash
npm install
npm run dev
npm run lint
npm run typecheck
npm run test
npm run build
```

## 4. Initial setup checklist

- [ ] Copy `.env.example` to `.env.local`.
- [ ] Add database URL.
- [ ] Add CoinGecko API key and verify a single Solana token request.
- [ ] Add Jupiter API key and verify a quote-only call.
- [ ] Set `SOLANA_CLUSTER=devnet`.
- [ ] Create a dedicated devnet publisher keypair.
- [ ] Run database migrations.
- [ ] Seed only curated assets and collateral evidence with source references.
- [ ] Start the app and test the overview, leaderboard and one asset page.

## 5. Repository hygiene

- Commit `.env.example`, not `.env.local`.
- Add `.env*` to `.gitignore`, then explicitly allow `.env.example`.
- Do not commit keypair JSON files, API responses containing secrets or database dumps with user data.
- Pin package versions with a lockfile.
- Document any manual provider access requirements.
