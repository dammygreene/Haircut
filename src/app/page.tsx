import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/badge";
import { NotAvailable } from "@/components/not-available";
import { METHODOLOGY_VERSION } from "@/domain/methodology";

export default function OverviewPage() {
  return (
    <>
      <PageHeader
        eyebrow="Collateral intelligence · Solana"
        title="How much of a Solana asset's value survives a forced sale?"
        description="HAIRCUT compares displayed market value with an estimated recovery, measured against a live executable quote and modelled liquidity. Every figure states where it came from."
      />
      <section className="grid gap-4 md:grid-cols-3">
        <Card title="Displayed value" tone="live" body="Reference price from CoinGecko onchain data, labelled LIVE DATA with its fetch time." />
        <Card title="Executable recovery" tone="quote" body="A Jupiter quote-only route, labelled QUOTE-BASED. It is never executed and never a trade." />
        <Card title="Stress scenarios" tone="simulated" body="Illustrative price and liquidity shocks, labelled SIMULATED. They are not probabilities." />
      </section>
      <section className="mt-8 rounded-[var(--radius-card)] border border-border bg-surface-1 p-6">
        <h2 className="text-lg font-semibold">Current data</h2>
        <p className="mt-2 text-sm text-text-secondary">
          No assessment has been published yet. Leaderboard rows appear only after a refresh has fetched and verified live inputs.
        </p>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <Stat label="Assessments" value={<NotAvailable reason="No refresh has run in this environment." />} />
          <Stat label="Verified collateral" value={<NotAvailable reason="Collateral evidence has not been loaded." />} />
          <Stat label="Methodology" value={<span className="mono">v{METHODOLOGY_VERSION}</span>} />
        </div>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link href="/leaderboard" className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accent-ink hover:bg-accent-strong">
            View leaderboard
          </Link>
          <Link href="/methodology" className="rounded-lg border border-border-strong px-4 py-2 text-sm font-medium hover:bg-surface-2">
            Read the methodology
          </Link>
        </div>
      </section>
      <section className="mt-8 flex flex-wrap gap-2 text-xs text-text-muted">
        <Badge tone="live">Live data</Badge>
        <Badge tone="quote">Quote-based</Badge>
        <Badge tone="simulated">Simulated</Badge>
        <Badge tone="verified">Onchain verified</Badge>
        <Badge tone="stale">Stale</Badge>
      </section>
    </>
  );
}

function Card({ title, body, tone }: { title: string; body: string; tone: "live" | "quote" | "simulated" }) {
  const label = tone === "live" ? "LIVE DATA" : tone === "quote" ? "QUOTE-BASED" : "SIMULATED";
  return (
    <div className="rounded-[var(--radius-card)] border border-border bg-surface-1 p-5">
      <Badge tone={tone}>{label}</Badge>
      <h2 className="mt-3 text-base font-semibold">{title}</h2>
      <p className="mt-2 text-sm text-text-secondary">{body}</p>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-lg bg-surface-2 p-4">
      <p className="text-xs text-text-muted uppercase tracking-wide">{label}</p>
      <div className="mt-1 text-lg">{value}</div>
    </div>
  );
}
