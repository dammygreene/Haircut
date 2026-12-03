import { describe, expect, it } from "vitest";
import { checkGenesisHash, GENESIS_HASHES } from "@/server/attestation/rpc";

describe("RPC cluster guard", () => {
  it("accepts an endpoint whose genesis hash matches the configured cluster", () => {
    expect(checkGenesisHash("devnet", GENESIS_HASHES.devnet!)).toEqual({ ok: true });
  });

  it("refuses a mainnet endpoint configured as devnet", () => {
    const r = checkGenesisHash("devnet", GENESIS_HASHES["mainnet-beta"]!);
    expect(r.ok).toBe(false);
  });

  it("refuses an unknown cluster and never guesses", () => {
    expect(checkGenesisHash("testnet", "anything").ok).toBe(false);
  });

  it("the two known clusters have distinct genesis hashes", () => {
    expect(GENESIS_HASHES.devnet).not.toBe(GENESIS_HASHES["mainnet-beta"]);
  });
});
