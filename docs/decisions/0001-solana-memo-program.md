# 0001. Solana Memo implementation: raw Memo instruction on web3.js v1

Status: accepted (2026-12-03)

## Context

Attestations write the canonical report hash to Solana with the Memo program. Two options were
considered:

1. Add `@solana-program/memo` (the official helper package, v0.16.0 at the time of review).
2. Build the Memo instruction directly with `@solana/web3.js` 1.99.0 (pinned), using the program ID.

`@solana-program/memo` targets the newer `@solana/kit` (web3.js v2) API. The attestation code,
its tests and the pinned dependency set are built on web3.js v1 `Transaction`. Adding the helper
would introduce a second Solana SDK for one instruction.

## Decision

Keep the direct instruction (option 2). The program IDs are the official ones and are pinned in
`src/server/attestation/constants.ts`:

| Constant | Program ID | Use |
|---|---|---|
| `MEMO_PROGRAM_CURRENT` | `Memo4c2pN8afCj432Lb7RMVKi9PbQnnW7ewFFaV3oAH` | New memos are written here |
| `MEMO_PROGRAM_LEGACY_V1` | `Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo` | Accepted for verification only |
| `MEMO_PROGRAM_LEGACY_V3` | `MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr` | Accepted for verification only |

`tests/server/constants.test.ts` asserts these values against the set exported by
`@solana-program/memo` 0.16.0 (`SUPPORTED_MEMO_PROGRAM_ADDRESSES`). If a future release changes the
set, the test fails and this decision must be revisited.

## Consequences

- No new Solana SDK dependency. The package is not installed; its published IDs are checked in a test.
- Verification reads the memo through `getTransaction` and accepts any listed program, so historical
  memos written with v1 or v3 remain verifiable.
- Any move to web3.js v2 would be a separate decision that also replaces the transaction code.
