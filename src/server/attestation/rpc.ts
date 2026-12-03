import "server-only";
import { Connection, Message, MessageV0, type VersionedMessage } from "@solana/web3.js";

/**
 * The minimal RPC surface the attestation flow needs. Production uses web3.js; tests use an
 * in-memory ledger that implements the same interface, so the state machine is exercised exactly.
 */
export interface SignatureStatus {
  err: unknown | null;
  slot: number;
  confirmed: boolean;
}

export interface FetchedTransaction {
  slot: number;
  err: unknown | null;
  message: VersionedMessage;
  signatures: string[];
}

export interface SolanaRpc {
  readonly cluster: string;
  getLatestBlockhash(): Promise<{ blockhash: string; lastValidBlockHeight: number }>;
  getBlockHeight(): Promise<number>;
  sendRawTransaction(raw: Uint8Array): Promise<string>;
  getSignatureStatus(signature: string): Promise<SignatureStatus | null>;
  getTransaction(signature: string): Promise<FetchedTransaction | null>;
}

/**
 * Published genesis hashes of the Solana clusters. A URL is only trusted for the cluster whose genesis
 * hash it reports, so a mainnet RPC URL can never publish or verify under SOLANA_CLUSTER=devnet.
 */
export const GENESIS_HASHES: Record<string, string> = {
  devnet: "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG",
  "mainnet-beta": "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d",
};

export function checkGenesisHash(cluster: string, reported: string): { ok: true } | { ok: false; reason: string } {
  const expected = GENESIS_HASHES[cluster];
  if (!expected) return { ok: false, reason: `Unknown cluster "${cluster}".` };
  if (reported !== expected) {
    return { ok: false, reason: `The RPC endpoint reports a different cluster from SOLANA_CLUSTER=${cluster}. Check SOLANA_RPC_URL.` };
  }
  return { ok: true };
}

export class Web3Rpc implements SolanaRpc {
  readonly cluster: string;
  private readonly conn: Connection;

  constructor(url: string, cluster: string) {
    this.cluster = cluster;
    this.conn = new Connection(url, { commitment: "confirmed", disableRetryOnRateLimit: false });
  }

  async getLatestBlockhash() {
    const r = await this.conn.getLatestBlockhash("confirmed");
    return { blockhash: r.blockhash, lastValidBlockHeight: r.lastValidBlockHeight };
  }

  /** Throws unless the endpoint is the configured cluster. Called before any signing or sending. */
  async assertCluster(): Promise<void> {
    const hash = await this.conn.getGenesisHash();
    const r = checkGenesisHash(this.cluster, hash);
    if (!r.ok) throw new Error(r.reason);
  }

  getBlockHeight() {
    return this.conn.getBlockHeight("confirmed");
  }

  async sendRawTransaction(raw: Uint8Array): Promise<string> {
    return this.conn.sendRawTransaction(raw, { skipPreflight: false, preflightCommitment: "confirmed", maxRetries: 3 });
  }

  async getSignatureStatus(signature: string): Promise<SignatureStatus | null> {
    const res = await this.conn.getSignatureStatuses([signature], { searchTransactionHistory: true });
    const s = res.value[0];
    if (!s) return null;
    return {
      err: s.err,
      slot: s.slot,
      confirmed: s.confirmationStatus === "confirmed" || s.confirmationStatus === "finalized",
    };
  }

  async getTransaction(signature: string): Promise<FetchedTransaction | null> {
    const tx = await this.conn.getTransaction(signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
    if (!tx) return null;
    return {
      slot: tx.slot,
      err: tx.meta?.err ?? null,
      message: tx.transaction.message,
      signatures: tx.transaction.signatures,
    };
  }
}

export function staticAccountKeys(msg: VersionedMessage): string[] {
  const keys = msg instanceof Message ? msg.accountKeys : (msg as MessageV0).staticAccountKeys;
  return keys.map((k) => k.toBase58());
}
