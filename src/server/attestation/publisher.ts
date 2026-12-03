import "server-only";
import bs58 from "bs58";
import { Keypair } from "@solana/web3.js";
import { getEnv } from "@/server/env";

/**
 * Publisher key handling. The secret is read from the server environment, never logged, never
 * returned, and never committed. Accepts base58 or a JSON byte array. If a public key is
 * configured, it must match the secret, so a mis-set variable fails loudly.
 */
export class PublisherConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PublisherConfigError";
  }
}

export function parseSecret(raw: string): Keypair {
  const v = raw.trim();
  let bytes: Uint8Array;
  if (v.startsWith("[")) {
    const arr = JSON.parse(v) as unknown;
    if (!Array.isArray(arr) || arr.length !== 64 || !arr.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) {
      throw new PublisherConfigError("Publisher key array is not a 64-byte keypair.");
    }
    bytes = Uint8Array.from(arr as number[]);
  } else {
    try {
      bytes = bs58.decode(v);
    } catch {
      throw new PublisherConfigError("Publisher secret is not valid base58.");
    }
    if (bytes.length !== 64) throw new PublisherConfigError("Publisher secret must decode to a 64-byte keypair.");
  }
  return Keypair.fromSecretKey(bytes);
}

export function publisherFromEnv(): Keypair {
  const env = getEnv();
  if (!env.HAIRCUT_PUBLISHER_SECRET_KEY.trim()) {
    throw new PublisherConfigError("HAIRCUT_PUBLISHER_SECRET_KEY is not set. Publishing needs the dedicated publisher key.");
  }
  const kp = parseSecret(env.HAIRCUT_PUBLISHER_SECRET_KEY);
  if (env.HAIRCUT_PUBLISHER_PUBLIC_KEY.trim() && env.HAIRCUT_PUBLISHER_PUBLIC_KEY.trim() !== kp.publicKey.toBase58()) {
    throw new PublisherConfigError("HAIRCUT_PUBLISHER_PUBLIC_KEY does not match the publisher secret.");
  }
  return kp;
}
