# 11. Security and Privacy

## 1. Threat model

Protect:

- CoinGecko and Jupiter API keys.
- HAIRCUT Solana publisher private key.
- Database credentials.
- Integrity of saved assessments and their hashes.
- Availability of public API routes against abuse.
- Users from misleading results or accidental wallet actions.

## 2. Secrets management

- Store secrets only in server environment variables or a managed secret store.
- Never use `NEXT_PUBLIC_` for API keys or private keys.
- Never include secrets in logs, error messages, source maps or client responses.
- Rotate credentials if they are exposed.
- Use separate keys for local, preview and production environments.

## 3. Wallet safety

- Public leaderboard and reports work without a wallet connection.
- Connecting a wallet must never request a seed phrase or private key.
- HAIRCUT does not request token approvals or spend user funds.
- A publisher key signs Memo attestations server-side. It is not a user's wallet.
- Clearly disclose the transaction network and purpose before any user-initiated signature, if that option is ever added.

## 4. Input validation

- Validate mint addresses and output mint allowlists.
- Validate decimal quantities, percentages and maximum position sizes.
- Reject NaN, Infinity, negative values and values with excessive precision.
- Limit request body size and query string length.
- Do not accept arbitrary external URLs for fetching metadata or collateral evidence.
- Escape token metadata and never render provider descriptions as trusted HTML.

## 5. API and infrastructure protections

- Apply IP and route-specific rate limits.
- Deduplicate concurrent assessment requests for the same asset/quantity/time bucket.
- Set request timeouts for external providers.
- Use exponential backoff with a retry ceiling.
- Protect internal cron routes with a secret and rotate it.
- Use database least-privilege credentials where possible.
- Add basic CSRF/origin controls to state-changing routes.
- Use secure, HTTP-only cookies only if authentication is added.

## 6. Data integrity

- Completed reports are immutable.
- Store methodology version and canonicalisation version with every report.
- Verify stored report hash before publishing an attestation.
- Record collateral evidence source and verification date.
- Never promote `WATCHLIST` to `VERIFIED_ACCEPTED` based only on a token's liquidity or popularity.
- Keep provider observation time separate from server fetch time.

## 7. Privacy

The MVP should not require user accounts or store connected wallet addresses. If a wallet address is used to fetch a portfolio, process the address for the request and avoid persistence unless the user explicitly saves a report. Do not store personal wallet labels or private notes.

## 8. Dependency and deployment hygiene

- Lock dependencies and review transitive package changes.
- Run dependency and static-analysis checks before submission.
- Use HTTPS.
- Keep database backups enabled.
- Restrict production dashboard access.
- Document the key rotation and incident response contact/process.

## 9. Incident response checklist

If a secret is exposed:

1. Disable or rotate the key immediately.
2. Inspect recent provider usage or publisher transactions.
3. Replace the secret in deployment configuration.
4. Redeploy and verify old credentials are no longer active.
5. Document the incident and affected reports/attestations.
