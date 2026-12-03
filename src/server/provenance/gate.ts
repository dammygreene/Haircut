import { COLLATERAL_MARKETS } from "@/server/collateral/registry";
import { tokenSchema } from "@/server/providers/coingecko";
import { mapToken } from "@/server/pipeline/mapping";
import { canonicalJson } from "@/domain/canonical";
import { D } from "@/domain/numeric";
import { summarize, type EvidenceRecord, type EvidenceSummary } from "./collector";
import type { ProvenancePolicy } from "./policy";
import { verifyEvidenceRecord } from "./verify";

/**
 * The publish gate. It decides from the stored evidence and trusted policy alone. It never reads
 * the assessment's dataMode as a grant. Every failure is returned, so refusals are explainable.
 * An empty result means the assessment may be signed.
 */

export interface GateFailure {
  code: string;
  detail: string;
}

export interface GateAssessment {
  publicId: string;
  mint: string;
  assessedAt: Date;
  status: string;
  completeness: string;
  dataMode: string;
  referencePriceUsd: string;
  inputSnapshot: unknown;
  resultSnapshot: unknown;
}

export interface GateInput {
  assessment: GateAssessment;
  /** All evidence rows captured by the assessment's refresh run. */
  evidence: EvidenceRecord[];
  policy: ProvenancePolicy;
  now: Date;
}

/** The endpoints a complete live assessment depends on, derived from trusted code and the snapshot. */
export function requiredEndpoints(mint: string, inputs: unknown): Array<{ name: string; test: (p: string) => boolean }> {
  const riskInput = (inputs as { riskInput?: { volatility?: unknown; quote?: { status?: string } } } | null)?.riskInput;
  const required: Array<{ name: string; test: (p: string) => boolean }> = [
    { name: "coingecko token", test: (p) => p.endsWith(`/onchain/networks/solana/tokens/${mint}`) },
    { name: "coingecko pools", test: (p) => p.endsWith(`/onchain/networks/solana/tokens/${mint}/pools`) },
    { name: "coingecko simple price", test: (p) => p.includes("/onchain/simple/networks/solana/token_price/") },
  ];
  if (riskInput?.volatility) required.push({ name: "coingecko OHLCV", test: (p) => /\/ohlcv\/day$/.test(p) });
  if (riskInput?.quote?.status === "ok") required.push({ name: "jupiter quote", test: (p) => p.endsWith("/swap/v2/order") });
  for (const m of COLLATERAL_MARKETS) {
    required.push({ name: `collateral ${m.protocol}`, test: (p) => p.endsWith(`/kamino-market/${m.marketId}/reserves/metrics`) });
  }
  return required;
}

export function evaluateProvenance(g: GateInput): GateFailure[] {
  const fails: GateFailure[] = [];
  const fail = (code: string, detail: string) => fails.push({ code, detail });
  const a = g.assessment;

  // Policy sanity: recorded fixtures can never be publishable, under any policy.
  if (g.policy.allowedIngestion.includes("recorded-fixture" as never)) {
    fail("POLICY_INVALID", "Policy allows recorded fixtures, which are never publishable.");
  }

  // Assessment classification, bound into the digest.
  if (a.status !== "complete") fail("ASSESSMENT_NOT_COMPLETE", "Only complete assessments are published.");
  if (a.completeness !== "HIGH") fail("COMPLETENESS_NOT_HIGH", "Completeness must be HIGH to publish.");

  // Every record in the run must be verifiable under this policy.
  const now = g.now.getTime();
  for (const r of g.evidence) {
    if (!g.policy.allowedIngestion.includes(r.ingestionSource)) {
      fail("INGESTION_NOT_ALLOWED", `Evidence #${r.sequence} came from ${r.ingestionSource}, which this policy does not accept.`);
    }
    if (r.environment !== g.policy.environment) {
      fail("ENVIRONMENT_MISMATCH", `Evidence #${r.sequence} was captured in ${r.environment}, not ${g.policy.environment}.`);
    }
    const hosts = g.policy.allowedHosts[r.provider] ?? [];
    if (!hosts.includes(r.host)) fail("HOST_NOT_ALLOWED", `Evidence #${r.sequence} came from a host this policy does not allow.`);
    const check = verifyEvidenceRecord(r, g.policy.trustedKeys);
    if (!check.ok) fail(check.code, `Evidence #${r.sequence}: ${check.detail}`);
    const fetched = Date.parse(r.fetchedAt);
    if (!Number.isFinite(fetched)) fail("MALFORMED_EVIDENCE", `Evidence #${r.sequence} has an invalid timestamp.`);
    else {
      if (now - fetched > g.policy.maxEvidenceAgeMs) fail("EVIDENCE_STALE", `Evidence #${r.sequence} is older than the publish age limit.`);
      if (fetched > now + 5_000) fail("EVIDENCE_IN_FUTURE", `Evidence #${r.sequence} is timestamped after the publish time.`);
    }
  }

  // The digest-bound summaries must match the stored records exactly, in both directions.
  const inputs = a.inputSnapshot as { evidence?: EvidenceSummary[]; riskInput?: { quote?: { outputRawAmount?: string } } } | null;
  const summaries = Array.isArray(inputs?.evidence) ? inputs!.evidence : null;
  if (!summaries) {
    fail("EVIDENCE_NOT_BOUND", "The assessment does not commit to any provider evidence.");
  } else {
    const bySeq = new Map(summaries.map((s) => [s.sequence, s]));
    for (const r of g.evidence) {
      const s = bySeq.get(r.sequence);
      if (!s) fail("EVIDENCE_UNREFERENCED", `Evidence #${r.sequence} is stored but not committed by the assessment.`);
      else if (canonicalJson(s) !== canonicalJson(summarize(r))) fail("EVIDENCE_MISMATCH", `Evidence #${r.sequence} differs from the committed summary.`);
    }
    for (const s of summaries) {
      if (!g.evidence.some((r) => r.sequence === s.sequence)) fail("EVIDENCE_MISSING", `Committed evidence #${s.sequence} is not stored.`);
    }
  }

  // Every endpoint the assessment depends on must have a successful captured response.
  const ok = g.evidence.filter((r) => r.httpStatus === 200);
  for (const req of requiredEndpoints(a.mint, a.inputSnapshot)) {
    if (!g.evidence.some((r) => req.test(r.endpoint))) fail("EVIDENCE_MISSING", `No captured response for ${req.name}.`);
    else if (!ok.some((r) => req.test(r.endpoint))) fail("EVIDENCE_NOT_OK", `The ${req.name} response was not successful.`);
  }

  // Values must be derivable from the captured bytes. The check is independent of any label.
  const tokenRec = ok.find((r) => /\/onchain\/networks\/solana\/tokens\/[^/]+$/.test(r.endpoint));
  if (tokenRec) {
    try {
      const parsed = tokenSchema.parse(JSON.parse(tokenRec.body));
      const facts = mapToken(a.mint, parsed);
      // Compare as decimals: the stored NUMERIC value is padded (e.g. 65.034979167100000000).
      const same = facts.priceUsd !== null && a.referencePriceUsd !== "" && D(facts.priceUsd).eq(D(a.referencePriceUsd));
      if (!same) fail("PRICE_MISMATCH", "Reference price does not match the captured token response.");
    } catch {
      fail("PRICE_UNVERIFIABLE", "The captured token response does not parse to the committed price.");
    }
  }
  const quoteRec = ok.find((r) => r.endpoint.endsWith("/swap/v2/order"));
  const committedOut = inputs?.riskInput?.quote?.outputRawAmount;
  if (committedOut !== undefined) {
    if (!quoteRec) fail("QUOTE_UNVERIFIABLE", "The committed quote has no captured response.");
    else {
      try {
        const body = JSON.parse(quoteRec.body) as { outAmount?: unknown };
        if (String(body.outAmount) !== committedOut) fail("QUOTE_MISMATCH", "Committed quote output does not match the captured response.");
      } catch {
        fail("QUOTE_UNVERIFIABLE", "The captured quote response is not valid JSON.");
      }
    }
  }

  // The label must follow from the evidence in both directions. It is a consequence, never a grant.
  const derived = g.evidence.length > 0 && g.evidence.every((r) => r.ingestionSource === "live-http") ? "live" : "recorded";
  if (a.dataMode !== derived) {
    fail("DATA_MODE_MISMATCH", `The assessment is labelled ${a.dataMode}, but its evidence makes it ${derived}.`);
  }
  return fails;
}
