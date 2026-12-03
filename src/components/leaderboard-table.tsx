import Link from "next/link";
import { CollateralChip } from "@/components/collateral-chip";
import { ProvenanceChip } from "@/components/provenance-chip";
import { HaircutBar } from "@/components/recovery-chart";
import { ageLabel, completenessLabel, dataLabel, formatUsd, formatUsdCompact, freshness, NA, quoteHaircutNumber, scenarioOf, severeHaircutNumber, shortMint, type AssessmentSummary } from "@/lib/view-model";

/** The leaderboard table. Pure: rows come from stored summaries, sorted by the caller. */
export function LeaderboardTable({ rows, nowMs, staleMinutes }: { rows: AssessmentSummary[]; nowMs: number; staleMinutes: number }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[960px] border-collapse text-left">
        <caption className="sr-only">Assets ranked by estimated severe-stress haircut</caption>
        <thead>
          <tr className="border-b border-border text-[11px] font-semibold tracking-[0.1em] text-text-muted uppercase">
            <th scope="col" className="w-12 py-3 pr-3">#</th>
            <th scope="col" className="py-3 pr-4">Asset</th>
            <th scope="col" className="py-3 pr-4">Collateral</th>
            <th scope="col" className="py-3 pr-4 text-right">Displayed value</th>
            <th scope="col" className="py-3 pr-4">Executable haircut</th>
            <th scope="col" className="py-3 pr-4">Severe stress haircut</th>
            <th scope="col" className="py-3 pr-4 text-right">Pool depth proxy</th>
            <th scope="col" className="py-3 pr-4">Status</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((a, i) => {
            const severe = scenarioOf(a, "severe");
            const fresh = freshness(a.assessedAt, nowMs, staleMinutes);
            const complete = completenessLabel(a);
            const quote = quoteHaircutNumber(a);
            return (
              <tr key={a.publicId} className="group border-b border-border/70 align-middle hover:bg-surface-2/60">
                <td className="num py-4 pr-3 text-sm text-text-muted">{i + 1}</td>
                <td className="py-4 pr-4">
                  <Link href={`/assets/${a.mint}`} className="block rounded-md focus-visible:outline-offset-4">
                    <span className="block text-sm font-semibold text-text-primary group-hover:text-accent-strong">{a.symbol}</span>
                    <span className="block text-xs text-text-muted">{a.name}</span>
                    <span className="mono block text-[11px] text-text-muted">{shortMint(a.mint)}</span>
                  </Link>
                </td>
                <td className="py-4 pr-4">
                  <CollateralChip status={a.collateralStatus} />
                  {a.collateralProtocol ? <span className="mt-1 block text-[11px] text-text-muted">{a.collateralProtocol}</span> : null}
                </td>
                <td className="num py-4 pr-4 text-right text-sm text-text-primary">{formatUsd(a.marketValueUsd)}</td>
                <td className="py-4 pr-4">
                  {a.quote.status === "ok" ? (
                    <div className="space-y-1">
                      <HaircutBar pct={quote} />
                      <ProvenanceChip label="QUOTE-BASED" />
                    </div>
                  ) : (
                    <span className="block max-w-[14rem] text-xs leading-relaxed text-text-muted" title={a.quote.reasonMessage ?? undefined}>
                      {NA}: {a.quote.reasonCode ?? "no route"}
                    </span>
                  )}
                </td>
                <td className="py-4 pr-4">
                  {severe?.status === "computed" ? (
                    <div className="space-y-1">
                      <HaircutBar pct={severeHaircutNumber(a)} />
                      <ProvenanceChip label="SIMULATED" />
                    </div>
                  ) : (
                    <span className="text-xs text-text-muted">{NA}</span>
                  )}
                </td>
                <td className="num py-4 pr-4 text-right text-sm text-text-secondary">{formatUsdCompact(a.depth.proxyUsd)}</td>
                <td className="py-4 pr-4">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <ProvenanceChip label={dataLabel(a.dataMode)} />
                    {complete ? <ProvenanceChip label={complete} /> : null}
                    {fresh === "stale" ? <ProvenanceChip label="STALE" /> : null}
                  </div>
                  <span className="mt-1 block text-[11px] text-text-muted">Assessed {ageLabel(a.assessedAt, nowMs)}</span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
