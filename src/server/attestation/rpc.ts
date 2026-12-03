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
