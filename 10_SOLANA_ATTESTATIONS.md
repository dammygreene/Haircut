# 10. Solana Assessment Attestations

## 1. Purpose

The Solana integration makes HAIRCUT assessments independently referenceable. The chain stores a compact, signed commitment to a report. The full report and provider inputs remain offchain.

This avoids placing large report JSON onchain and gives DAOs or risk committees a durable transaction reference.

## 2. What the attestation proves

If the verification procedure succeeds, it proves that:

1. The configured HAIRCUT authority signed a Solana transaction.
2. The transaction included a memo containing the expected assessment identifier and report digest.
3. The offchain report currently hashes to that digest.

It does **not** prove that the data sources were correct, that the model was economically accurate, that the market would have behaved as simulated, or that a protocol accepted the recommendation.

## 3. Report canonicalisation

Before hashing:

- Select only the canonical report fields, not UI-only fields.
- Sort object keys recursively.
- Use UTF-8 encoding.
- Use fixed decimal-string representations, not binary floating-point values.
- Normalise timestamps to ISO-8601 UTC.
- Exclude volatile fields such as page view counts and last-rendered time.
- Include methodology version and data-source timestamps.

Compute SHA-256 over the canonical byte sequence. Store the lowercase hexadecimal digest.

The canonicalisation version must be stored with the report. Changing canonicalisation rules requires a version change.

## 4. Memo format

Keep the memo short enough for transaction-size and compute constraints. Suggested format:

```text
HAIRCUT|v1|<assessmentShortId>|<sha256Hex>
```

Do not place the full report, private user data or a large list of provider values in the memo.

## 5. Signing and publishing flow

1. User or scheduled service requests attestation for a complete assessment.
2. Server loads the immutable report and recomputes its hash.
3. Server builds the memo instruction with the expected program ID.
4. Server creates the transaction using a recent blockhash.
5. HAIRCUT authority signs and sends the transaction.
6. Server waits for the configured commitment level and fetches transaction details.
7. Server parses the memo instruction/log and checks that the digest matches.
8. Server records transaction signature, slot, confirmation time and verification state.
9. UI displays `ONCHAIN VERIFIED` only after the verification succeeds.

Use devnet during development. Mainnet-beta publishing should be enabled only after the key, funding and retry process have been tested.

## 6. Authority model

For the hackathon MVP, a dedicated HAIRCUT publisher key signs report commitments. Keep it separate from personal wallets and application deployment credentials.

- Use a managed secret store or secure signing service where available.
- Do not commit the keypair JSON or base58 secret to the repository.
- Restrict publishing to server-side code.
- Add a publication rate limit and idempotency key.
- Log the public key and signature, never the secret.

An optional later enhancement is a second reviewer/wallet co-signature. Do not add multi-signature complexity to the MVP unless it is already working.

## 7. Verification logic

A report is verified only if all checks pass:

- Transaction exists on the configured cluster.
- Transaction is confirmed at the required commitment.
- Memo program ID is the expected Memo program.
- Memo payload matches the expected format.
- Assessment ID matches.
- Memo hash equals stored report hash.
- Recomputed current report hash equals the same value.

If any check fails, return `verified: false` with a clear reason. A submitted transaction is not the same as a confirmed attestation.

## 8. UI states

- `NOT PUBLISHED`: no attestation requested.
- `PENDING`: transaction submitted but not yet confirmed/verified.
- `ONCHAIN VERIFIED`: all verification checks pass.
- `FAILED`: transaction failed or verification mismatch.

Display cluster, publisher public key, transaction signature, memo, timestamp and Explorer link. Clearly say "Report hash verified on Solana", not "Risk result verified by Solana".

## 9. Idempotency and retries

Use a unique attestation record per assessment. If the request is repeated after a confirmed transaction, return the existing record. If the transaction was submitted but confirmation timed out, search/confirm the known signature before submitting another transaction. Do not create repeated Memo transactions for the same assessment due to a transient timeout.
