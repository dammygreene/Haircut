# 17. AI Coding Agent Implementation Guide

Use this as the master build instruction for Antigravity, Cursor or another coding agent. Read the rest of the documentation pack before making architectural choices.

---

## Master instruction

Build **HAIRCUT**, a polished Solana collateral intelligence web application for a single Long Tail hackathon submission in the Trading & Financial Markets track.

### Product outcome

The main experience is a public Haircut Leaderboard that compares reference market value with quote-based and simulated recovery for real Solana assets. A user can open an asset assessment, inspect data provenance and assumptions, run stress scenarios and verify a report hash committed to Solana.

### Non-negotiable design requirements

- Modern institutional fintech aesthetic.
- Dark but readable interface, restrained mint accent, careful data visualisation.
- Easy navigation with four primary destinations only: Overview, Leaderboard, Simulator, Methodology.
- Desktop left sidebar and top utility bar; mobile compact top bar and bottom navigation.
- No generic dashboard wall of cards, excessive gradients, neon glow, random charts or unnecessary controls.
- Put the main recovery comparison above the fold on the assessment page.
- Provide skeleton, empty, stale, unavailable and error states.
- Responsive from 320 px mobile to large desktop.
- Follow `02_UI_UX_SPEC.md` and `03_VISUAL_DESIGN_SYSTEM.md` exactly unless a documented issue requires a change.

### Non-negotiable product requirements

- Public pages work without wallet connection.
- Token mint address, not symbol, is the canonical asset identifier.
- Accepted collateral status must have a verifiable evidence source.
- Use CoinGecko Onchain API meaningfully for Solana token and pool data.
- Use Jupiter Swap API V2 for quote-only sell estimates. Never execute swaps.
- Keep provider keys server-side.
- Use one pure, deterministic, versioned TypeScript risk engine.
- Every displayed metric has a source and timestamp or an explicit simulated label.
- Quote results are `QUOTE-BASED`, model outputs are `SIMULATED`, provider observations are `LIVE DATA` only within configured freshness thresholds, and confirmed report commitments are `ONCHAIN VERIFIED`.
- Never show unavailable values as zero.
- Save immutable assessment reports and canonical SHA-256 digests.
- Publish the digest in a Solana Memo instruction and verify the confirmed transaction before showing `ONCHAIN VERIFIED`.

### Architecture rules

- Next.js App Router and TypeScript.
- Tailwind CSS and shadcn/ui customised to the design system.
- PostgreSQL with Drizzle migrations.
- Decimal-safe calculations with `decimal.js` or an equivalent decimal library.
- Provider adapters for CoinGecko, Jupiter and Solana RPC.
- Keep external API clients and signing code server-only.
- Use Zod for request/environment validation.
- Use mocks/fixtures for tests; do not make the risk engine call a provider directly.
- Do not introduce microservices, AI chat, subscriptions, tokens, governance or unrelated features.

### Build sequence

1. Scaffold repository, app shell, design tokens, lint/typecheck/test.
2. Build CoinGecko adapter and curated asset registry.
3. Build normalised market data and persistence.
4. Build Jupiter quote-only adapter.
5. Implement and test the risk engine.
6. Build overview, leaderboard, asset detail, simulator and methodology.
7. Add report persistence and canonical hash.
8. Add Solana Memo publishing and verification on devnet.
9. Add production deployment, monitoring and QA.
10. Prepare three-minute demo and submission materials.

### Data integrity rules

- Do not invent assets, prices, reserves, pool data, collateral listings, transaction signatures or platform metrics.
- If the data provider is unavailable, show a truthful stale/unavailable state.
- Do not infer accepted collateral from a DEX pool listing.
- A quote is a non-executed point-in-time estimate.
- CoinGecko `reserve_in_usd` is a pool reserve estimate, not directly executable sell-side liquidity.
- Stress outputs must disclose the depth proxy and model assumptions.
- Never call a model output an oracle value or guaranteed recovery.

### UX acceptance target

A new visitor should understand the product from the overview, open the leaderboard in one click, find an asset, and understand the recovery comparison in under two minutes. The assessment page should reveal detailed assumptions progressively without hiding important caveats.

### Development behaviour

- Before adding a new package, explain why it is needed in the PR/commit description.
- Keep components small and feature-oriented.
- Do not use placeholder demo numbers in visible production pages.
- Add unit tests for every risk formula and canonicalisation rule.
- Add integration tests for provider adapters and Solana attestation verification.
- Run lint, typecheck, tests and production build after each major phase.
- Keep the README and `.env.example` current.
- When something cannot be implemented correctly within scope, expose the limitation rather than fabricating a result.

### Definition of done

A production build is available, a real CoinGecko-backed Solana asset is displayed, the leaderboard and simulator work, the report labels and assumptions are clear, the report hash is verifiable in a Solana transaction, the UI works on mobile, tests pass, and a clean-browser demo can be repeated.

---

## Required files to read before implementation

1. `00_PROJECT_BRIEF.md`
2. `01_PRODUCT_REQUIREMENTS.md`
3. `02_UI_UX_SPEC.md`
4. `03_VISUAL_DESIGN_SYSTEM.md`
5. `05_TECHNICAL_ARCHITECTURE.md`
6. `07_RISK_METHODOLOGY.md`
7. `08_DATA_INTEGRATIONS.md`
8. `10_SOLANA_ATTESTATIONS.md`
9. `12_TESTING_QA.md`
10. `18_DECISIONS_AND_ASSUMPTIONS.md`
