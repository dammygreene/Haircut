/**
 * Client-safe view model. Plain data only: no database, no secrets, no risk maths. Every number here
 * is copied from a stored assessment (the result snapshot written by the refresh pipeline). Nothing is
 * recomputed in the UI, so a value on screen is always the value the methodology produced.
 */

export type CollateralStatus = "VERIFIED_ACCEPTED" | "WATCHLIST" | "NOT_VERIFIED" | "DELISTED_OR_DISABLED";
export type Completeness = "HIGH" | "MEDIUM" | "LOW";
export type AssessmentStatus = "complete" | "incomplete" | "failed";
export type DataMode = "live" | "recorded";
export type AttestationState = "NOT_PUBLISHED" | "PENDING" | "ONCHAIN VERIFIED" | "FAILED";

export interface ScenarioView {
  key: "standard" | "moderate" | "severe" | "custom";
  name: string;
  status: "computed" | "withheld" | "unavailable";
  priceShockPct: string;
  liquidityReductionPct: string;
  recoveryUsd: string | null;
  recoveryPct: string | null;
  haircutPct: string | null;
  baseSource: "QUOTE" | "MODEL_NO_QUOTE" | null;
  reason: string | null;
  assumptions: string[];
}

export interface QuoteView {
  status: "ok" | "unavailable";
  reasonCode: string | null;
  reasonMessage: string | null;
  recoveryUsd: string | null;
  haircutPct: string | null;
  priceImpactPct: string | null;
  routeLabels: string[];
}

export interface PoolView {
  name: string | null;
  dexId: string | null;
  address: string;
  included: boolean;
  reserveUsd: string | null;
  volume24hUsd: string | null;
  poolCreatedAt: string | null;
  exclusionReasons: string[];
}

export interface CollateralView {
  status: CollateralStatus;
  protocol: string | null;
  maxLtv: string | null;
  reasonCode: string;
  reviewNote: string;
  evidenceUrl: string | null;
  evidenceReference: string | null;
  checkedAt: string;
}

export interface AssessmentSummary {
  publicId: string;
  mint: string;
  symbol: string;
  name: string;
  assessedAt: string;
  status: AssessmentStatus;
  completeness: Completeness;
  completenessReasons: string[];
  collateralStatus: CollateralStatus;
  collateralProtocol: string | null;
  collateralMaxLtv: string | null;
  dataMode: DataMode;
  quantity: string;
  referencePriceUsd: string | null;
  marketValueUsd: string | null;
  quote: QuoteView;
  scenarios: ScenarioView[];
  depth: { proxyUsd: string | null; poolName: string | null; sharePct: string | null; includedPoolCount: number; excludedPoolCount: number };
  flags: string[];
  attestationState: AttestationState;
  evidenceCount: number;
  methodologyVersion: string;
  canonicalizationVersion: string;
}

/* ---------------- labels ---------------- */

export type ProvenanceLabel = "LIVE" | "RECORDED" | "SIMULATED" | "QUOTE-BASED" | "VERIFIED" | "INCOMPLETE" | "STALE" | "NOT PUBLISHED";

export function dataLabel(mode: DataMode): ProvenanceLabel {
  return mode === "live" ? "LIVE" : "RECORDED";
}

export function completenessLabel(a: Pick<AssessmentSummary, "status" | "completeness">): ProvenanceLabel | null {
  return a.status === "complete" ? null : "INCOMPLETE";
}

export function attestationLabel(state: AttestationState): ProvenanceLabel {
  return state === "ONCHAIN VERIFIED" ? "VERIFIED" : "NOT PUBLISHED";
}

export const LABEL_MEANING: Record<ProvenanceLabel, string> = {
  LIVE: "Fetched from provider endpoints during the refresh that produced this assessment.",
  RECORDED: "Built from recorded development fixtures. Not live market information.",
  SIMULATED: "A stress scenario applied to stored inputs. Illustrative, not a forecast.",
  "QUOTE-BASED": "Derived from a Jupiter quote-only route for the standard quantity. Never executed.",
  VERIFIED: "The Solana memo hash was read back from the chain and matches the stored report.",
  INCOMPLETE: "Missing a required input, so the assessment is not complete and cannot be attested.",
  STALE: "Older than the freshness window. Shown for reference, not as the current position.",
  "NOT PUBLISHED": "No onchain attestation exists for this assessment.",
};

export type Tone = "live" | "quote" | "simulated" | "verified" | "stale" | "warning" | "neutral" | "danger";

export function labelTone(label: ProvenanceLabel): Tone {
  switch (label) {
    case "LIVE":
      return "live";
    case "RECORDED":
      return "neutral";
    case "SIMULATED":
      return "simulated";
    case "QUOTE-BASED":
      return "quote";
    case "VERIFIED":
      return "verified";
    case "INCOMPLETE":
      return "warning";
    case "STALE":
      return "stale";
    default:
      return "neutral";
  }
}

export const COLLATERAL_COPY: Record<CollateralStatus, { title: string; meaning: string; tone: Tone }> = {
  VERIFIED_ACCEPTED: {
    title: "Verified accepted",
    meaning: "A reserve for this mint in the Kamino primary market has a positive maximum LTV in the fetched evidence.",
    tone: "verified",
  },
  WATCHLIST: {
    title: "Watchlist",
    meaning: "No reserve evidence, but a curated manual review places this mint on the watchlist.",
    tone: "warning",
  },
  NOT_VERIFIED: {
    title: "Not verified",
    meaning: "No usable evidence was found. Missing data is never treated as acceptance.",
    tone: "neutral",
  },
  DELISTED_OR_DISABLED: {
    title: "Delisted or disabled",
    meaning: "The market lists this mint, but every reserve shows a maximum LTV of zero.",
    tone: "danger",
  },
};

/* ---------------- freshness ---------------- */

export type Freshness = "current" | "stale";

export function freshness(assessedAtIso: string, nowMs: number, staleAfterMinutes: number): Freshness {
  const t = Date.parse(assessedAtIso);
  if (!Number.isFinite(t)) return "stale";
  return nowMs - t > staleAfterMinutes * 60_000 ? "stale" : "current";
}

export function ageLabel(assessedAtIso: string, nowMs: number): string {
  const t = Date.parse(assessedAtIso);
  if (!Number.isFinite(t)) return "time unknown";
  const mins = Math.max(0, Math.round((nowMs - t) / 60_000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 48) return `${hours} h ago`;
  return `${Math.round(hours / 24)} days ago`;
}

/* ---------------- formatting (display only) ---------------- */

const usdFmt = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const usdPreciseFmt = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 });
const compactFmt = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

/** Missing values render as an explicit "Not available", never as zero. */
export const NA = "Not available";

export function formatUsd(v: string | null | undefined, precise = false): string {
  if (v === null || v === undefined || v === "") return NA;
  const n = Number(v);
  if (!Number.isFinite(n)) return NA;
  return precise ? usdPreciseFmt.format(n) : usdFmt.format(n);
}

export function formatUsdCompact(v: string | null | undefined): string {
  if (v === null || v === undefined || v === "") return NA;
  const n = Number(v);
  if (!Number.isFinite(n)) return NA;
  return `$${compactFmt.format(n)}`;
}

export function formatPct(v: string | null | undefined, digits = 1): string {
  if (v === null || v === undefined || v === "") return NA;
  const n = Number(v);
  if (!Number.isFinite(n)) return NA;
  return `${n.toFixed(digits)}%`;
}

export function formatTimestamp(iso: string | null | undefined): string {
  if (!iso) return NA;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return NA;
  return `${d.toISOString().replace("T", " ").slice(0, 16)} UTC`;
}

export function shortMint(mint: string): string {
  return mint.length > 12 ? `${mint.slice(0, 4)}…${mint.slice(-4)}` : mint;
}

/* ---------------- derived reads (no new maths) ---------------- */

export function scenarioOf(a: AssessmentSummary, key: ScenarioView["key"]): ScenarioView | null {
  return a.scenarios.find((s) => s.key === key) ?? null;
}

/** Sort key for the leaderboard: severe haircut, highest first. Missing values sort last. */
export function severeHaircutNumber(a: AssessmentSummary): number | null {
  const v = scenarioOf(a, "severe")?.haircutPct;
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function quoteHaircutNumber(a: AssessmentSummary): number | null {
  const v = a.quote.haircutPct;
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** One plain-language sentence, built only from stored fields. */
export function headline(a: AssessmentSummary): string {
  const severe = scenarioOf(a, "severe");
  if (!severe || severe.status !== "computed" || severe.haircutPct === null) {
    return `The severe stress scenario is not available for this assessment (${a.completenessReasons[0] ?? "inputs incomplete"}).`;
  }
  const mv = formatUsd(a.marketValueUsd);
  const rec = formatUsd(severe.recoveryUsd);
  return `A ${mv} position would be modelled at about ${rec} under severe stress, a ${formatPct(severe.haircutPct)} haircut.`;
}
