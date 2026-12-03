import { describe, expect, it } from "vitest";
import {
  MEMO_PROGRAM_CURRENT,
  MEMO_PROGRAM_LEGACY_V1,
  MEMO_PROGRAM_LEGACY_V3,
  MEMO_PROGRAMS_FOR_VERIFICATION,
} from "@/server/attestation/constants";

/** The set published by @solana-program/memo 0.16.0 (SUPPORTED_MEMO_PROGRAM_ADDRESSES). See docs/decisions/0001. */
const PUBLISHED_MEMO_PROGRAMS = [
  "Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo",
  "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr",
  "Memo4c2pN8afCj432Lb7RMVKi9PbQnnW7ewFFaV3oAH",
];

describe("Memo program IDs", () => {
  it("match the published @solana-program/memo set exactly", () => {
    expect([...MEMO_PROGRAMS_FOR_VERIFICATION].sort()).toEqual([...PUBLISHED_MEMO_PROGRAMS].sort());
  });

  it("write new memos with the current program and accept the legacy programs for verification only", () => {
    expect(MEMO_PROGRAM_CURRENT).toBe("Memo4c2pN8afCj432Lb7RMVKi9PbQnnW7ewFFaV3oAH");
    expect(MEMO_PROGRAMS_FOR_VERIFICATION).toContain(MEMO_PROGRAM_LEGACY_V1);
    expect(MEMO_PROGRAMS_FOR_VERIFICATION).toContain(MEMO_PROGRAM_LEGACY_V3);
  });
});
