import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { CANONICALIZATION_VERSION, METHODOLOGY, METHODOLOGY_VERSION, SOLANA_MINTS, defaultScenarios } from "@/domain/methodology";

export const metadata: Metadata = { title: "Methodology" };

export default function MethodologyPage() {
  const m = METHODOLOGY;
  const scenarios = defaultScenarios();
  return (
    <>
      <PageHeader
        eyebrow={`Methodology v${METHODOLOGY_VERSION}`}
        title="Methodology"
        description={`Every threshold and formula used to produce a HAIRCUT assessment. Version ${METHODOLOGY_VERSION}, last updated ${m.lastUpdated}. Canonicalisation ${CANONICALIZATION_VERSION}.`}
      />
      <div className="grid gap-5">
        <Section title="What is measured">
          <p>
            Market value is quantity multiplied by the CoinGecko reference price (LIVE DATA). The executable recovery is the USDC
            output of a Jupiter quote-only order for the standard notional, labelled QUOTE-BASED. The haircut is the share of
            market value not recovered. Quotes are evidence of route output at one moment. HAIRCUT never executes a swap.
          </p>
          <Formula>QuoteHaircutPct = max(0, 1 − QuoteRecoveryUSD / MarketValueUSD) × 100</Formula>
        </Section>

        <Section title="Pool inclusion">
          <ul className="list-disc space-y-1 pl-5">
            <li>Pools younger than {m.pools.minAgeDays} days are excluded.</li>
            <li>Pools whose creation time is unknown are excluded.</li>
            <li>Pools with a missing or zero reserve are excluded. A missing reserve is never treated as zero.</li>
            <li>Prices more than {m.pools.outlierPct}% from the reserve-weighted median are outliers and excluded.</li>
            <li>The counterpart token must be SOL, USDC or USDT when the pool is used as a reference.</li>
          </ul>
          <p className="mt-3 text-text-secondary">{m.depth.definition}</p>
        </Section>

        <Section title="Liquidity impact model">
          <p className="text-text-secondary">{m.impact.definition}</p>
          <Formula>i(MV, D) = min({m.impact.maxImpact}, {m.impact.coefficient} × (MV / max(D, {m.depth.minimumDepthUsd}))^{m.impact.exponent})</Formula>
        </Section>

        <Section title="Stress scenarios (SIMULATED)">
          <p className="text-text-secondary">
            Scenarios are illustrative stresses, not forecasts or probabilities. A scenario is withheld when input completeness is
            LOW.
          </p>
          <Formula>ScenarioRecovery = BaseRecovery × (1 − priceShock) × (1 − additionalImpact)</Formula>
          <ul className="mt-3 list-disc space-y-1 pl-5">
            {scenarios.map((s) => (
              <li key={s.key}>
                {s.label}: {s.priceShockPct}% price shock, {s.liquidityReductionPct}% liquidity reduction
              </li>
            ))}
          </ul>
        </Section>

        <Section title="Freshness and completeness">
          <ul className="list-disc space-y-1 pl-5">
            <li>Price is LIVE DATA within {m.reference.priceFreshSeconds} seconds.</li>
            <li>Pool data is current within {m.reference.poolFreshSeconds} seconds.</li>
            <li>A quote is current within {m.reference.quoteFreshSeconds} seconds.</li>
            <li>
              Completeness is LOW for a stale price, a price divergence above {m.reference.maxDivergencePct}%, or a missing reference
              price. It is MEDIUM for fewer than two included pools, no depth proxy, no quote, or fewer than seven daily candles.
            </li>
          </ul>
        </Section>

        <Section title="Attestation and verification">
          <p className="text-text-secondary">
            Each assessment is serialised as canonical JSON (sorted keys, NFC strings, UTC timestamps, decimal strings), hashed with
            SHA-256, and the hash is written to a Solana Memo transaction as <span className="mono">HAIRCUT|v1|id|sha256</span>.
            Verification re-reads the memo from RPC and recomputes the hash from the stored report. Memo program:{" "}
            <span className="mono break-all">Memo4c2pN8afCj432Lb7RMVKi9PbQnnW7ewFFaV3oAH</span>. Wrapped SOL mint:{" "}
            <span className="mono break-all">{SOLANA_MINTS.SOL}</span>.
          </p>
        </Section>

        <Section title="Limits">
          <ul className="list-disc space-y-1 pl-5">
            <li>Depth is an estimated proxy from pool reserves, not a measure of sell-side order book liquidity.</li>
            <li>Collateral status reflects the protocol listing at the time of the refresh, not an endorsement.</li>
            <li>This is research output, not financial advice or a lending decision.</li>
          </ul>
        </Section>
      </div>
    </>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-[var(--radius-card)] border border-border bg-surface-1 p-6">
      <h2 className="mb-3 text-lg font-semibold">{title}</h2>
      <div className="space-y-3 text-sm leading-relaxed text-text-primary">{children}</div>
    </section>
  );
}

function Formula({ children }: { children: React.ReactNode }) {
  return <pre className="mono overflow-x-auto rounded-lg bg-surface-2 p-3 text-xs text-text-secondary whitespace-pre-wrap">{children}</pre>;
}
