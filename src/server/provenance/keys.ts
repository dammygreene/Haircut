import "server-only";
import { Keypair } from "@solana/web3.js";

/** A fresh Ed25519 identity for one process, used only where no trusted ingestion key is needed. */
export function randomKeypair(): Keypair {
  return Keypair.generate();
}
