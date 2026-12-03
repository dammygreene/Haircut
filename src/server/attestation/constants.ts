/**
 * Solana Memo program IDs. New memos are written with the current program. Historical memos written
 * with earlier programs are accepted for verification only (`@solana-program/memo` 0.16.0 lists these).
 */
export const MEMO_PROGRAM_CURRENT = "Memo4c2pN8afCj432Lb7RMVKi9PbQnnW7ewFFaV3oAH";
export const MEMO_PROGRAM_LEGACY_V1 = "Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo";
export const MEMO_PROGRAM_LEGACY_V3 = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
export const MEMO_PROGRAMS_FOR_VERIFICATION: readonly string[] = [MEMO_PROGRAM_CURRENT, MEMO_PROGRAM_LEGACY_V1, MEMO_PROGRAM_LEGACY_V3];

/** How long the publisher waits for confirmation in one request before reporting PENDING. */
export const CONFIRM_POLL_ATTEMPTS = 30;
export const CONFIRM_POLL_INTERVAL_MS = 1_000;
