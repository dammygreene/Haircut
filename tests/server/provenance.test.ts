import { describe, expect, it } from "vitest";
import { Keypair } from "@solana/web3.js";
import bs58 from "bs58";
import { eq, sql } from "drizzle-orm";
import { openPglite, type Db } from "@/server/db/client";
import { applyMigrations } from "@/server/db/migrate";
import { assets } from "@/server/db/schema";
import { findAssessmentByPublicId, findEvidenceForAssessment } from "@/server/db/repo";
import { refreshAsset } from "@/server/pipeline/refresh";
import { fetchKaminoReserves } from "@/server/collateral/kamino";
import { COLLATERAL_MARKETS } from "@/server/collateral/registry";
import { SOLANA_MINTS } from "@/domain/methodology";
import { canonicalJson } from "@/domain/canonical";
import {
  EvidenceCollector,
  redactUrl,
  sha256Hex,
  signEvidence,
  summarize,
  type EvidenceRecord,
  type SignedEvidenceFields,
} from "@/server/provenance/collector";
import { evaluateProvenance, type GateFailure, type GateInput } from "@/server/provenance/gate";
import { verifyEvidenceRecord } from "@/server/provenance/verify";
import {
  ConfigurationError,
  assertProductionConfig,
  liveCollector,
  parseTrustedKeys,
  productionViolations,
  runtimePolicy,
  type ProvenancePolicy,
} from "@/server/provenance/policy";
import type { ServerEnv } from "@/server/env";
import { noSleep, syntheticCompleteFetch, testCollector, testPolicy, testSigner, testSources } from "./transport";

/**
 * Provenance tests. Each rejection has a negative test. Evidence comes from the real pipeline, then
 * is tampered with in memory or re-signed with keys the test controls. Database immutability is
 * checked against real stored rows. Nothing here claims live or devnet verification.
 */

const SOL = SOLANA_MINTS.SOL;
const codes = (fails: GateFailure[]) => fails.map((f) => f.code);

async function freshDb(): Promise<Db> {
  const h = await openPglite("memory://");
  await applyMigrations(h);
  return h.db;
}

async function seedComplete(db: Db) {
  const out = await refreshAsset(db, testSources(syntheticCompleteFetch()), { mint: SOL, runKey: `prov-${Math.random()}` });
  if (out.kind !== "assessed" || out.status !== "complete") throw new Error("expected a complete assessment: " + JSON.stringify(out));
  return out;
}

/** Builds the gate input from stored rows, the way the publisher does. */
async function gateInput(db: Db, publicId: string, policy: ProvenancePolicy = testPolicy()): Promise<GateInput & { evidence: EvidenceRecord[] }> {
  const a = await findAssessmentByPublicId(db, publicId);
  if (!a) throw new Error("missing assessment");
  const [asset] = await db.select({ mint: assets.mintAddress }).from(assets).where(eq(assets.id, a.assetId));
  return {
    assessment: {
      publicId: a.publicId,
      mint: asset!.mint,
      assessedAt: a.assessedAt,
      status: a.status,
      completeness: a.completeness,
      dataMode: a.dataMode,
      referencePriceUsd: a.referencePriceUsd ?? "",
      inputSnapshot: a.inputSnapshot,
      resultSnapshot: a.resultSnapshot,
    },
    evidence: await findEvidenceForAssessment(db, a.id),
    policy,
    now: new Date(),
  };
}

function fieldsOf(r: EvidenceRecord): SignedEvidenceFields {
  const { body: _b, signature: _s, ...rest } = r;
  return rest;
}

/** Re-signs a record with the given key. Models an attacker that holds that key. */
function resign(r: EvidenceRecord, patch: Partial<EvidenceRecord> = {}, signer: Keypair = testSigner()): EvidenceRecord {
  const merged = { ...r, ...patch };
  const fields = { ...fieldsOf(merged), signingKey: bs58.encode(signer.publicKey.toBytes()) };
  return { ...merged, ...fields, signature: signEvidence(fields, signer) };
}

function find(evidence: EvidenceRecord[], re: RegExp): EvidenceRecord {
  const r = evidence.find((e) => re.test(e.endpoint));
  if (!r) throw new Error(`no evidence for ${re}`);
  return r;
}
const replaceIn = (list: EvidenceRecord[], target: EvidenceRecord, next: EvidenceRecord) =>
  list.map((e) => (e.sequence === target.sequence ? next : e));

describe("provenance: positive path", () => {
  it("a complete pipeline assessment passes the gate under the test policy", async () => {
    const db = await freshDb();
    const out = await seedComplete(db);
    const input = await gateInput(db, out.publicId);
    expect(input.evidence.length).toBeGreaterThanOrEqual(4);
    expect(evaluateProvenance(input)).toEqual([]);
  });

  it("the stored label follows from the evidence: test-transport evidence is recorded, never live", async () => {
    const db = await freshDb();
    const out = await seedComplete(db);
    const a = await findAssessmentByPublicId(db, out.publicId);
    expect(a?.dataMode).toBe("recorded");
    const ev = await findEvidenceForAssessment(db, a!.id);
    expect(ev.every((e) => e.ingestionSource === "test-transport" && e.environment === "test")).toBe(true);
  });
});

describe("provenance: who produced the evidence (ingestion source, environment, key, host)", () => {
  it("test transports cannot satisfy production: source, environment and key are all rejected", async () => {
    const db = await freshDb();
    const out = await seedComplete(db);
    const prod = testPolicy({ environment: "production", allowedIngestion: ["live-http"], trustedKeys: [Keypair.generate().publicKey.toBytes()] });
    const c = codes(evaluateProvenance(await gateInput(db, out.publicId, prod)));
    expect(c).toContain("INGESTION_NOT_ALLOWED");
    expect(c).toContain("ENVIRONMENT_MISMATCH");
    expect(c).toContain("UNTRUSTED_KEY");
  });

  it("a fixture label flipped with a trusted key is still refused by the policy", async () => {
    const db = await freshDb();
    const out = await seedComplete(db);
    const input = await gateInput(db, out.publicId);
    const relabelled = input.evidence.map((e) => resign(e, { ingestionSource: "recorded-fixture" }));
    expect(codes(evaluateProvenance({ ...input, evidence: relabelled }))).toContain("INGESTION_NOT_ALLOWED");
  });

  it("changing the ingestion label without re-signing breaks the signature", async () => {
    const db = await freshDb();
    const out = await seedComplete(db);
    const input = await gateInput(db, out.publicId);
    const flipped = input.evidence.map((e) => ({ ...e, ingestionSource: "live-http" as const }));
    expect(codes(evaluateProvenance({ ...input, evidence: flipped }))).toContain("SIGNATURE_INVALID");
  });

  it("evidence signed by an unknown key is rejected", async () => {
    const db = await freshDb();
    const out = await seedComplete(db);
    const input = await gateInput(db, out.publicId);
    const foreign = input.evidence.map((e) => resign(e, {}, Keypair.generate()));
    expect(codes(evaluateProvenance({ ...input, evidence: foreign }))).toContain("UNTRUSTED_KEY");
  });

  it("a signature made with another key, under the trusted key's name, does not verify", async () => {
    const db = await freshDb();
    const out = await seedComplete(db);
    const input = await gateInput(db, out.publicId);
    const forged = input.evidence.map((e) => {
      const fields = { ...fieldsOf(e), signingKey: bs58.encode(testSigner().publicKey.toBytes()) };
      return { ...e, signingKey: fields.signingKey, signature: signEvidence(fields, Keypair.generate()) };
    });
    expect(codes(evaluateProvenance({ ...input, evidence: forged }))).toContain("SIGNATURE_INVALID");
  });

  it("evidence from a host the provider does not own is rejected even when correctly signed", async () => {
    const db = await freshDb();
    const out = await seedComplete(db);
    const input = await gateInput(db, out.publicId);
    const evil = replaceIn(input.evidence, input.evidence[0]!, resign(input.evidence[0]!, { host: "evil.example" }));
    expect(codes(evaluateProvenance({ ...input, evidence: evil }))).toContain("HOST_NOT_ALLOWED");
  });

  it("evidence from another environment is rejected", async () => {
    const db = await freshDb();
    const out = await seedComplete(db);
    const input = await gateInput(db, out.publicId);
    const other = input.evidence.map((e) => resign(e, { environment: "staging" }));
    expect(codes(evaluateProvenance({ ...input, evidence: other }))).toContain("ENVIRONMENT_MISMATCH");
  });

  it("a policy that admits recorded fixtures is itself invalid", async () => {
    const db = await freshDb();
    const out = await seedComplete(db);
    const input = await gateInput(db, out.publicId, testPolicy({ allowedIngestion: ["test-transport", "recorded-fixture" as never] }));
    expect(codes(evaluateProvenance(input))).toContain("POLICY_INVALID");
  });
});

describe("provenance: freshness", () => {
  it("stale evidence is rejected before signing", async () => {
    const db = await freshDb();
    const out = await seedComplete(db);
    const input = await gateInput(db, out.publicId, testPolicy({ maxEvidenceAgeMs: 60_000 }));
    const later = { ...input, now: new Date(Date.now() + 2 * 3600_000) };
    expect(codes(evaluateProvenance(later))).toContain("EVIDENCE_STALE");
  });

  it("evidence timestamped after the publish time is rejected", async () => {
    const db = await freshDb();
    const out = await seedComplete(db);
    const input = await gateInput(db, out.publicId);
    const earlier = { ...input, now: new Date(Date.parse(input.evidence[0]!.fetchedAt) - 3600_000) };
    expect(codes(evaluateProvenance(earlier))).toContain("EVIDENCE_IN_FUTURE");
  });

  it("an invalid evidence timestamp is rejected as malformed", async () => {
    const db = await freshDb();
    const out = await seedComplete(db);
    const input = await gateInput(db, out.publicId);
    const bad = replaceIn(input.evidence, input.evidence[0]!, resign(input.evidence[0]!, { fetchedAt: "not-a-date" }));
    expect(codes(evaluateProvenance({ ...input, evidence: bad }))).toContain("MALFORMED_EVIDENCE");
  });
});

describe("provenance: integrity of captured bytes and committed values", () => {
  const tokenPriceTamper = (body: string) => body.replace(/"price_usd":"[^"]*"/, '"price_usd":"1.00"');

  it("a body changed without updating its digest is rejected", async () => {
    const db = await freshDb();
    const out = await seedComplete(db);
    const input = await gateInput(db, out.publicId);
    const tok = find(input.evidence, /\/tokens\/[^/]+$/);
    const tampered = replaceIn(input.evidence, tok, { ...tok, body: tokenPriceTamper(tok.body) });
    expect(codes(evaluateProvenance({ ...input, evidence: tampered }))).toContain("BODY_DIGEST_MISMATCH");
  });

  it("a body changed and re-signed by a trusted key is still caught by the committed summary and the value check", async () => {
    const db = await freshDb();
    const out = await seedComplete(db);
    const input = await gateInput(db, out.publicId);
    const tok = find(input.evidence, /\/tokens\/[^/]+$/);
    const body = tokenPriceTamper(tok.body);
    const forged = replaceIn(input.evidence, tok, resign(tok, { body, bodySha256: sha256Hex(body) }));
    const c = codes(evaluateProvenance({ ...input, evidence: forged }));
    expect(c).toContain("EVIDENCE_MISMATCH");
    expect(c).toContain("PRICE_MISMATCH");
  });

  it("a committed reference price that differs from the captured response is rejected", async () => {
    const db = await freshDb();
    const out = await seedComplete(db);
    const input = await gateInput(db, out.publicId);
    expect(codes(evaluateProvenance({ ...input, assessment: { ...input.assessment, referencePriceUsd: "1.00" } }))).toContain("PRICE_MISMATCH");
  });

  it("a committed quote output that differs from the captured Jupiter response is rejected", async () => {
    const db = await freshDb();
    const out = await seedComplete(db);
    const input = await gateInput(db, out.publicId);
    const snap = JSON.parse(JSON.stringify(input.assessment.inputSnapshot)) as { riskInput: { quote: { outputRawAmount: string } } };
    snap.riskInput.quote.outputRawAmount = "1";
    expect(codes(evaluateProvenance({ ...input, assessment: { ...input.assessment, inputSnapshot: snap } }))).toContain("QUOTE_MISMATCH");
  });

  it("a non-success response that is treated as a required source is rejected", async () => {
    const db = await freshDb();
    const out = await seedComplete(db);
    const input = await gateInput(db, out.publicId);
    const tok = find(input.evidence, /\/tokens\/[^/]+$/);
    const down = replaceIn(input.evidence, tok, resign(tok, { httpStatus: 503 }));
    expect(codes(evaluateProvenance({ ...input, evidence: down }))).toContain("EVIDENCE_NOT_OK");
  });

  it("a required endpoint with no captured response is rejected", async () => {
    const db = await freshDb();
    const out = await seedComplete(db);
    const input = await gateInput(db, out.publicId);
    const tok = find(input.evidence, /\/tokens\/[^/]+$/);
    const without = input.evidence.filter((e) => e.sequence !== tok.sequence);
    expect(codes(evaluateProvenance({ ...input, evidence: without }))).toContain("EVIDENCE_MISSING");
  });

  it("stored evidence that the assessment does not commit to is rejected", async () => {
    const db = await freshDb();
    const out = await seedComplete(db);
    const input = await gateInput(db, out.publicId);
    const extra = resign({ ...input.evidence[0]!, sequence: 999 });
    expect(codes(evaluateProvenance({ ...input, evidence: [...input.evidence, extra] }))).toContain("EVIDENCE_UNREFERENCED");
  });

  it("a committed record that is no longer stored is rejected", async () => {
    const db = await freshDb();
    const out = await seedComplete(db);
    const input = await gateInput(db, out.publicId);
    expect(codes(evaluateProvenance({ ...input, evidence: input.evidence.slice(1) }))).toContain("EVIDENCE_MISSING");
  });

  it("an assessment with no committed evidence at all is rejected", async () => {
    const db = await freshDb();
    const out = await seedComplete(db);
    const input = await gateInput(db, out.publicId);
    const { evidence: _e, ...rest } = input.assessment.inputSnapshot as Record<string, unknown>;
    expect(codes(evaluateProvenance({ ...input, assessment: { ...input.assessment, inputSnapshot: rest } }))).toContain("EVIDENCE_NOT_BOUND");
  });

  it("a summary that differs from the stored record is rejected", async () => {
    const db = await freshDb();
    const out = await seedComplete(db);
    const input = await gateInput(db, out.publicId);
    const snap = JSON.parse(JSON.stringify(input.assessment.inputSnapshot)) as { evidence: Array<{ httpStatus: number }> };
    snap.evidence[0]!.httpStatus = 500;
    expect(codes(evaluateProvenance({ ...input, assessment: { ...input.assessment, inputSnapshot: snap } }))).toContain("EVIDENCE_MISMATCH");
  });
});

describe("provenance: labels and status cannot grant publishing", () => {
  it("a live label on non-live evidence is rejected", async () => {
    const db = await freshDb();
    const out = await seedComplete(db);
    const input = await gateInput(db, out.publicId);
    expect(codes(evaluateProvenance({ ...input, assessment: { ...input.assessment, dataMode: "live" } }))).toContain("DATA_MODE_MISMATCH");
  });

  it("an incomplete assessment is rejected whatever its evidence", async () => {
    const db = await freshDb();
    const out = await seedComplete(db);
    const input = await gateInput(db, out.publicId);
    expect(codes(evaluateProvenance({ ...input, assessment: { ...input.assessment, status: "incomplete" } }))).toContain("ASSESSMENT_NOT_COMPLETE");
  });

  it("completeness below HIGH is rejected", async () => {
    const db = await freshDb();
    const out = await seedComplete(db);
    const input = await gateInput(db, out.publicId);
    expect(codes(evaluateProvenance({ ...input, assessment: { ...input.assessment, completeness: "MEDIUM" } }))).toContain("COMPLETENESS_NOT_HIGH");
  });
});

describe("provenance: stored evidence is append-only", () => {
  it("UPDATE and DELETE on provider_evidence are rejected by the database", async () => {
    const db = await freshDb();
    await seedComplete(db);
    // Drizzle wraps the driver error, so assert the rejection and that the stored bytes are unchanged.
    const before = await db.execute(sql`SELECT body FROM provider_evidence ORDER BY sequence LIMIT 1`);
    await expect(db.execute(sql`UPDATE provider_evidence SET body = 'tampered'`)).rejects.toThrow();
    await expect(db.execute(sql`DELETE FROM provider_evidence`)).rejects.toThrow();
    const after = await db.execute(sql`SELECT body FROM provider_evidence ORDER BY sequence LIMIT 1`);
    expect(after).toEqual(before);
  });
});

describe("provenance: record verification and capture", () => {
  it("verifyEvidenceRecord accepts a genuine record and names each failure", async () => {
    const db = await freshDb();
    const out = await seedComplete(db);
    const [rec] = (await gateInput(db, out.publicId)).evidence;
    const trusted = [testSigner().publicKey.toBytes()];
    expect(verifyEvidenceRecord(rec!, trusted)).toEqual({ ok: true });
    expect(verifyEvidenceRecord({ ...rec!, body: rec!.body + " " }, trusted)).toMatchObject({ code: "BODY_DIGEST_MISMATCH" });
    expect(verifyEvidenceRecord(rec!, [Keypair.generate().publicKey.toBytes()])).toMatchObject({ code: "UNTRUSTED_KEY" });
    expect(verifyEvidenceRecord({ ...rec!, signature: "not base58 !!" }, trusted)).toMatchObject({ code: "MALFORMED_EVIDENCE" });
    expect(verifyEvidenceRecord({ ...rec!, host: "evil.example" }, trusted)).toMatchObject({ code: "SIGNATURE_INVALID" });
  });

  it("redactUrl removes credential-like query parameters", () => {
    const u = redactUrl("https://x.test/a?apikey=SECRET&x_api_key=S2&page=2");
    expect(u.searchParams.get("apikey")).toBe("[redacted]");
    expect(u.searchParams.get("x_api_key")).toBe("[redacted]");
    expect(u.searchParams.get("page")).toBe("2");
    expect(u.toString()).not.toContain("SECRET");
  });

  it("failed upstream responses are captured too, so a failure is evidence, not silence", async () => {
    const collector = testCollector();
    await fetchKaminoReserves({
      protocol: COLLATERAL_MARKETS[0]!.protocol,
      marketId: COLLATERAL_MARKETS[0]!.marketId,
      fetchImpl: (async () => new Response("upstream down", { status: 503 })) as unknown as typeof fetch,
      sleep: noSleep,
      capture: collector.capture,
    }).catch(() => undefined);
    const recs = collector.drain();
    expect(recs.length).toBeGreaterThanOrEqual(1);
    expect(recs.every((r) => r.httpStatus === 503 && r.body === "upstream down")).toBe(true);
    expect(verifyEvidenceRecord(recs[0]!, [testSigner().publicKey.toBytes()])).toEqual({ ok: true });
  });

  it("a collector serves one run: a second claim is refused", () => {
    const c = testCollector();
    c.claim();
    expect(() => c.claim()).toThrow(/already used/);
  });

  it("summaries are canonical: the same record always produces the same bound bytes", async () => {
    const db = await freshDb();
    const out = await seedComplete(db);
    const [rec] = (await gateInput(db, out.publicId)).evidence;
    expect(canonicalJson(summarize(rec!))).toBe(canonicalJson(summarize({ ...rec! })));
    expect(new EvidenceCollector({ ingestionSource: "test-transport", environment: "test", signer: testSigner() })).toBeTruthy();
  });
});

describe("ingestion-key rotation", () => {
  it("parses a comma-separated set of trusted keys and refuses malformed or duplicate entries", () => {
    const a = Keypair.generate().publicKey.toBase58();
    const b = Keypair.generate().publicKey.toBase58();
    expect(parseTrustedKeys(`${a}, ${b}`)).toHaveLength(2);
    expect(() => parseTrustedKeys(`${a},${a}`)).toThrow(/twice/);
    expect(() => parseTrustedKeys("not-a-key")).toThrow(ConfigurationError);
    expect(() => parseTrustedKeys("")).toThrow(ConfigurationError);
  });

  it("during overlap, evidence from either key verifies; after retirement, the old key's evidence is refused", async () => {
    const db = await freshDb();
    const out = await seedComplete(db);
    const input = await gateInput(db, out.publicId);
    const oldKey = testSigner();
    const newKey = Keypair.generate();
    const signedByOld = input.evidence; // test identity acts as the outgoing key
    const bothTrusted = testPolicy({ trustedKeys: [oldKey.publicKey.toBytes(), newKey.publicKey.toBytes()] });
    expect(evaluateProvenance({ ...input, policy: bothTrusted, evidence: signedByOld })).toEqual([]);
    const onlyNew = testPolicy({ trustedKeys: [newKey.publicKey.toBytes()] });
    expect(codes(evaluateProvenance({ ...input, policy: onlyNew, evidence: signedByOld }))).toContain("UNTRUSTED_KEY");
  });

  it("the live collector refuses a signer that is not in the trusted set", () => {
    const signer = Keypair.generate();
    const env = { APP_ENV: "development", HAIRCUT_EVIDENCE_SIGNING_KEY: bs58.encode(signer.secretKey), HAIRCUT_EVIDENCE_PUBLIC_KEY: testSigner().publicKey.toBase58() } as unknown as ServerEnv;
    expect(() => liveCollector(env)).toThrow(/not in HAIRCUT_EVIDENCE_PUBLIC_KEY/);
    const overlap = { ...env, HAIRCUT_EVIDENCE_PUBLIC_KEY: `${testSigner().publicKey.toBase58()},${signer.publicKey.toBase58()}` } as unknown as ServerEnv;
    expect(liveCollector(overlap).ingestionSource).toBe("live-http");
  });
});

describe("production configuration", () => {
  const good = {
    APP_ENV: "production",
    DATABASE_URL: "postgres://haircut:pw@db.example.com:5432/haircut",
    COINGECKO_API_KEY: "k",
    COINGECKO_API_BASE_URL: "https://pro-api.coingecko.com/api/v3",
    JUPITER_API_BASE_URL: "https://api.jup.ag/swap/v2",
    SOLANA_RPC_URL: "https://rpc.example.com",
    NEXT_PUBLIC_APP_URL: "https://haircut.example.com",
    HAIRCUT_EVIDENCE_SIGNING_KEY: bs58.encode(testSigner().secretKey),
    HAIRCUT_EVIDENCE_PUBLIC_KEY: testSigner().publicKey.toBase58(),
    RATE_LIMIT_SALT: "a-real-salt",
    CRON_SECRET: "c",
    ATTESTATION_PUBLISHING: "disabled",
    HAIRCUT_PUBLISHER_SECRET_KEY: "",
    ATTESTATION_MAX_EVIDENCE_AGE_SECONDS: 900,
  } as unknown as ServerEnv;
  const with_ = (p: Partial<Record<string, unknown>>) => ({ ...good, ...p }) as unknown as ServerEnv;

  it("a compliant production environment has no violations and yields a live-only policy", () => {
    expect(productionViolations(good)).toEqual([]);
    const p = runtimePolicy(good);
    expect(p.allowedIngestion).toEqual(["live-http"]);
  });

  it("PGlite, a non-Postgres URL or a plain-HTTP database is refused in production", () => {
    expect(productionViolations(with_({ DATABASE_URL: "file:.data/haircut-pglite" }))).toEqual(expect.arrayContaining([expect.stringMatching(/PostgreSQL/)]));
    expect(productionViolations(with_({ DATABASE_URL: "" }))[0]).toMatch(/PostgreSQL/);
  });

  it("a CoinGecko base URL on a non-allowed host, or plain HTTP, is refused", () => {
    expect(productionViolations(with_({ COINGECKO_API_BASE_URL: "https://api.coingecko.com/api/v3" }))).toEqual(expect.arrayContaining([expect.stringMatching(/COINGECKO_API_BASE_URL/)]));
    expect(productionViolations(with_({ COINGECKO_API_BASE_URL: "http://pro-api.coingecko.com/api/v3" }))).toEqual(expect.arrayContaining([expect.stringMatching(/COINGECKO_API_BASE_URL/)]));
  });

  it("a Jupiter base URL on a non-allowed host is refused", () => {
    expect(productionViolations(with_({ JUPITER_API_BASE_URL: "https://evil.example/swap/v2" }))).toEqual(expect.arrayContaining([expect.stringMatching(/JUPITER_API_BASE_URL/)]));
  });

  it("plain-HTTP RPC or app URLs are refused", () => {
    expect(productionViolations(with_({ SOLANA_RPC_URL: "http://rpc.example.com" }))).toEqual(expect.arrayContaining([expect.stringMatching(/SOLANA_RPC_URL/)]));
    expect(productionViolations(with_({ NEXT_PUBLIC_APP_URL: "http://haircut.example.com" }))).toEqual(expect.arrayContaining([expect.stringMatching(/NEXT_PUBLIC_APP_URL/)]));
  });

  it("missing evidence keys, the default salt and a missing cron secret are refused", () => {
    const v = productionViolations(with_({ HAIRCUT_EVIDENCE_SIGNING_KEY: "", HAIRCUT_EVIDENCE_PUBLIC_KEY: "", RATE_LIMIT_SALT: "local-development-salt", CRON_SECRET: "" }));
    expect(v.join(" ")).toMatch(/SIGNING_KEY/);
    expect(v.join(" ")).toMatch(/PUBLIC_KEY/);
    expect(v.join(" ")).toMatch(/RATE_LIMIT_SALT/);
    expect(v.join(" ")).toMatch(/CRON_SECRET/);
  });

  it("publishing enabled without a publisher key is refused", () => {
    expect(productionViolations(with_({ ATTESTATION_PUBLISHING: "enabled", HAIRCUT_PUBLISHER_SECRET_KEY: "" }))).toEqual(
      expect.arrayContaining([expect.stringMatching(/PUBLISHER_SECRET_KEY/)]),
    );
  });

  it("assertProductionConfig throws in production and is silent outside it", () => {
    expect(() => assertProductionConfig(with_({ DATABASE_URL: "file:x" }))).toThrow(ConfigurationError);
    expect(() => assertProductionConfig(with_({ APP_ENV: "development", DATABASE_URL: "file:x" }))).not.toThrow();
  });

  it("runtimePolicy refuses to build from a non-compliant production environment", () => {
    expect(() => runtimePolicy(with_({ HAIRCUT_EVIDENCE_PUBLIC_KEY: "not-a-key" }))).toThrow(ConfigurationError);
    expect(() => runtimePolicy(with_({ HAIRCUT_EVIDENCE_PUBLIC_KEY: bs58.encode(new Uint8Array(10)) }))).toThrow(ConfigurationError);
  });

  it("the live collector refuses a signing key that does not match the trusted public key", () => {
    expect(() => liveCollector(with_({ HAIRCUT_EVIDENCE_PUBLIC_KEY: Keypair.generate().publicKey.toBase58() }))).toThrow(ConfigurationError);
    expect(liveCollector(good).ingestionSource).toBe("live-http");
  });
});
