# 13. Deployment and Operations

## 1. Environments

### Local

- Local Next.js app.
- Local or Supabase development database.
- Solana devnet.
- Test provider keys.
- Mock fixtures available for deterministic UI development.

### Preview

- Isolated preview database or safe schema.
- Devnet attestation only.
- Restricted cron and API access.
- No production signing key.

### Production/demo

- Vercel or equivalent web host.
- Managed PostgreSQL.
- Mainnet-beta only if the signing path has passed release gates.
- Dedicated production provider keys and authority signer.
- Monitoring and structured logs.

## 2. Environment separation

Do not share a Solana publisher key between local, preview and production. Do not point a development environment at the production database.

## 3. Scheduled jobs

Initial jobs:

- Refresh curated asset metadata.
- Refresh token and pool snapshots.
- Refresh OHLCV for monitored pools at an appropriate cadence.
- Recheck collateral evidence.
- Generate/update leaderboard assessment snapshots.
- Re-verify pending attestations.

Each job must be idempotent and record the last successful run. A failed refresh must not erase the last successful snapshot.

## 4. Observability

Track:

- Provider request count, latency, errors and `429` responses.
- Cache hit ratio.
- Assets with stale or incomplete data.
- Quote success rate and no-route rate.
- Assessment calculation failures.
- Memo transaction submissions and confirmation failures.
- Web vitals and API response times.

Use structured logs with request ID, asset mint and assessment ID where appropriate. Do not log API keys, private keys or full personal wallet data.

## 5. Operational thresholds

- Alert if CoinGecko errors persist beyond the retry window.
- Alert if a large share of monitored assets become stale.
- Alert on any attestation digest mismatch.
- Alert if the authority wallet balance is too low for configured transaction fees.
- Alert if the scheduler has not completed a successful cycle within its expected interval.

## 6. Rollback

- Keep the previous working deployment available.
- Use migrations that support rollback or a documented forward-fix.
- Do not delete historical assessments during a release.
- If a methodology bug is found, mark affected assessment versions as superseded and generate corrected new assessments. Never silently rewrite a report that has already been attested.

## 7. Public demo safety

- Display the last refresh time.
- Use rate limiting on anonymous assessment creation.
- Disable user-triggered mainnet attestation until tested.
- Provide a stable sample asset set and direct assessment links.
- Prepare a short fallback video in case an external API is unavailable during judging.
