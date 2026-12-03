import Link from "next/link";
import type { Metadata } from "next";
import { ArrowRight } from "lucide-react";
import { PageShell } from "@/components/page-shell";
import { Kpi, Panel } from "@/components/panel";
import { ProvenanceChip } from "@/components/provenance-chip";
import { EmptyState, ErrorState, RecordedNotice } from "@/components/states";
import { ageLabel, formatPct, formatTimestamp, formatUsd, headline, NA, severeHaircutNumber, type AssessmentSummary } from "@/lib/view-model";
import { loadLatestSummaries, overviewOf } from "@/server/read/assessments";
import { readStore, staleMinutes } from "@/server/read/safe";
import { CollateralChip } from "@/components/collateral-chip";
import { HaircutBar } from "@/components/recovery-chart";

export const metadata: Metadata = { title: "Overview" };
export const dynamic = "force-dynamic";

export default async function OverviewPage() {
  const result = await readStore((db) => loadLatestSummaries(db));
  const nowMs = Date.now();
  const stale = staleMinutes();

  return (
    <PageShell
      eyebrow="Solana collateral intelligence"
      title="Overview"
      description="How much of a displayed collateral position would survive a sale or a market stress. Every figure carries its source label."
    >
      {!result.ok ? <ErrorState message={result.message} /> : null}
      {result.ok && result.data.length === 0 ? (
        <Panel>
          <EmptyState
            title="No assessments are stored yet"
            body="The store is reachable but holds no assessment. Run the recorded seed to load development data, or a live refresh once provider keys are configured."
            action={{ href: "/methodology", label: "Read how assessments are built" }}
          />
        </Panel>
      ) : null}
      {result.ok && result.data.length > 0 ? <OverviewBody rows={result.data} nowMs={nowMs} staleMinutes={stale} /> : null}
    </PageShell>
  );
}

function OverviewBody({ rows, nowMs, staleMinutes }: { rows: AssessmentSummary[]; nowMs: number; staleMinutes: number }) {
  const o = overviewOf(rows);
  const hasRecorded = o.dataModes.recorded > 0;
  const hasLive = o.dataModes.live > 0;
  return (
    <div className="space-y-8">
      {hasRecorded ? <RecordedNotice /> : null}

      <section aria-label="Key figures" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Assets assessed" value={o.assessedAssets} note={`${o.completeAssessments} complete, ${o.assessedAssets - o.completeAssessments} incomplete`} />
        <Kpi
          label="Verified collateral"
          value={o.verifiedCollateral}
          note="Positive maximum LTV in the fetched Kamino reserve evidence"
          chip={<ProvenanceChip label="VERIFIED" />}
        />
        <Kpi
          label="Median severe haircut"
          value={formatPct(o.medianSevereHaircutPct)}
          note="Across the latest assessment of each asset"
          chip={<ProvenanceChip label="SIMULATED" />}
        />
        <Kpi
          label="Newest assessment"
          value={o.latestAssessedAt ? ageLabel(o.latestAssessedAt, nowMs) : NA}
          note={formatTimestamp(o.latestAssessedAt)}
        />
      </section>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Panel
          title="Highest severe-stress haircuts"
          subtitle="The three assets where the stressed recovery falls furthest below the displayed value."
          aside={
            <Link href="/leaderboard" className="inline-flex items-center gap-1 text-xs font-semibold text-accent-strong hover:underline">
              Full leaderboard <ArrowRight className="size-3.5" aria-hidden />
            </Link>
          }
        >
          <ol className="divide-y divide-border">
            {o.highestSevere.map((a, i) => (
              <li key={a.publicId} className="grid gap-3 py-4 first:pt-0 last:pb-0 sm:grid-cols-[2rem_minmax(0,1fr)_auto] sm:items-center">
                <span className="num text-sm text-text-muted">{i + 1}</span>
                <div className="min-w-0 space-y-1">
                  <Link href={`/assets/${a.mint}`} className="text-sm font-semibold text-text-primary hover:text-accent-strong">
                    {a.symbol} <span className="font-normal text-text-muted">{a.name}</span>
                  </Link>
                  <p className="text-xs leading-relaxed text-text-secondary">{headline(a)}</p>
                </div>
                <div className="sm:w-40">
                  <HaircutBar pct={severeHaircutNumber(a)} />
                </div>
              </li>
            ))}
          </ol>
        </Panel>

        <Panel title="Data basis" subtitle="What the figures above are built from. Nothing is mixed silently.">
          <ul className="space-y-4 text-sm">
            <li className="flex items-start justify-between gap-4">
              <div>
                <p className="font-medium text-text-primary">Recorded development assessments</p>
                <p className="text-xs text-text-muted">Built from stored offline fixtures.</p>
              </div>
              <div className="flex items-center gap-2">
                <span className="num text-sm font-semibold">{o.dataModes.recorded}</span>
                <ProvenanceChip label="RECORDED" />
              </div>
            </li>
            <li className="flex items-start justify-between gap-4">
              <div>
                <p className="font-medium text-text-primary">Live provider assessments</p>
                <p className="text-xs text-text-muted">{hasLive ? "Fetched during a live refresh." : "None stored. No live refresh has been recorded."}</p>
              </div>
              <div className="flex items-center gap-2">
                <span className="num text-sm font-semibold">{o.dataModes.live}</span>
                <ProvenanceChip label="LIVE" />
              </div>
            </li>
            <li className="flex items-start justify-between gap-4">
              <div>
                <p className="font-medium text-text-primary">Onchain verified</p>
                <p className="text-xs text-text-muted">Memo hash read back from Solana.</p>
              </div>
              <div className="flex items-center gap-2">
                <span className="num text-sm font-semibold">{o.attestedVerified}</span>
                <ProvenanceChip label="VERIFIED" />
              </div>
            </li>
          </ul>
          <p className="mt-5 border-t border-border pt-4 text-xs leading-relaxed text-text-muted">
            Freshness window: {staleMinutes} minutes. Older snapshots are marked STALE.
          </p>
        </Panel>
      </div>

      <Panel title="Collateral status by asset" subtitle="Whether each asset is accepted as collateral in the Kamino primary market.">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((a) => (
            <Link
              key={a.publicId}
              href={`/assets/${a.mint}`}
              className="flex items-center justify-between gap-3 rounded-lg border border-border bg-surface-2/50 p-4 hover:border-border-strong"
            >
              <div className="min-w-0">
                <p className="text-sm font-semibold">{a.symbol}</p>
                <p className="truncate text-xs text-text-muted">{formatUsd(a.marketValueUsd)} displayed</p>
              </div>
              <CollateralChip status={a.collateralStatus} />
            </Link>
          ))}
        </div>
      </Panel>
      <p className="text-xs text-text-muted">
        Figures are copied from stored assessments. The overview does not recalculate risk.
      </p>
    </div>
  );
}
