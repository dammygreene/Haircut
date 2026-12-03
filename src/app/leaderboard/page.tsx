import type { Metadata } from "next";
import { PageShell } from "@/components/page-shell";
import { Panel } from "@/components/panel";
import { LeaderboardTable } from "@/components/leaderboard-table";
import { ProvenanceChip } from "@/components/provenance-chip";
import { EmptyState, ErrorState, RecordedNotice, StaleBanner } from "@/components/states";
import { ageLabel, freshness, severeHaircutNumber, type AssessmentSummary } from "@/lib/view-model";
import { loadLatestSummaries } from "@/server/read/assessments";
import { readStore, staleMinutes } from "@/server/read/safe";

export const metadata: Metadata = { title: "Collateral leaderboard" };
export const dynamic = "force-dynamic";

/** Ranks by the severe-stress haircut. Assets with no computed severe value sort last, never first. */
function rank(rows: AssessmentSummary[]): AssessmentSummary[] {
  return [...rows].sort((a, b) => {
    const va = severeHaircutNumber(a);
    const vb = severeHaircutNumber(b);
    if (va === null && vb === null) return a.symbol.localeCompare(b.symbol);
    if (va === null) return 1;
    if (vb === null) return -1;
    return vb - va;
  });
}

export default async function LeaderboardPage() {
  const result = await readStore((db) => loadLatestSummaries(db));
  const nowMs = Date.now();
  const stale = staleMinutes();

  return (
    <PageShell
      eyebrow="Collateral leaderboard"
      title="Which collateral loses the most under stress"
      description="Ranked by the severe-stress haircut: the share of displayed value that would not be recovered. Read across each row: collateral status, executable exit, stressed recovery and the depth behind it."
    >
      {!result.ok ? <ErrorState message={result.message} /> : null}
      {result.ok && result.data.length === 0 ? (
        <Panel>
          <EmptyState title="No assessments to rank" body="The leaderboard is built from stored assessments. None exist yet. Seed the recorded development data or run a refresh." action={{ href: "/", label: "Back to overview" }} />
        </Panel>
      ) : null}
      {result.ok && result.data.length > 0 ? (
        <>
          {result.data.some((a) => a.dataMode === "recorded") ? <RecordedNotice /> : null}
          {result.data.some((a) => freshness(a.assessedAt, nowMs, stale) === "stale") ? (
            <StaleBanner ageText={ageLabel(result.data.find((a) => freshness(a.assessedAt, nowMs, stale) === "stale")!.assessedAt, nowMs)} minutes={stale} />
          ) : null}
          <Panel
            title="Ranking"
            subtitle="Executable haircut comes from a Jupiter quote-only route. Severe stress is a simulation on the stored inputs. A blank cell means no value was available."
            aside={
              <div className="flex flex-wrap gap-2">
                <ProvenanceChip label="QUOTE-BASED" />
                <ProvenanceChip label="SIMULATED" />
                <ProvenanceChip label="RECORDED" />
              </div>
            }
            className="p-0"
          >
            <div className="p-5">
              <LeaderboardTable rows={rank(result.data)} nowMs={nowMs} staleMinutes={stale} />
            </div>
          </Panel>
        </>
      ) : null}
    </PageShell>
  );
}
