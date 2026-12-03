import type { Metadata } from "next";
import { PageShell } from "@/components/page-shell";
import { Panel } from "@/components/panel";
import { Simulator } from "@/components/simulator";
import { EmptyState, ErrorState, RecordedNotice } from "@/components/states";
import { loadLatestSummaries } from "@/server/read/assessments";
import { readStore } from "@/server/read/safe";

export const metadata: Metadata = { title: "Stress simulator" };
export const dynamic = "force-dynamic";

export default async function SimulatorPage({ searchParams }: { searchParams: Promise<{ a?: string }> }) {
  const { a } = await searchParams;
  const result = await readStore((db) => loadLatestSummaries(db));
  return (
    <PageShell
      eyebrow="Interactive stress"
      title="Stress simulator"
      description="Move the price shock and liquidity reduction. The methodology reruns on the stored inputs of one assessment, so you see how recovery responds without any new market data."
    >
      {!result.ok ? <ErrorState message={result.message} /> : null}
      {result.ok && result.data.length === 0 ? (
        <Panel>
          <EmptyState title="Nothing to simulate yet" body="A simulation needs a stored assessment with its inputs. Seed the recorded data or run a refresh first." action={{ href: "/", label: "Back to overview" }} />
        </Panel>
      ) : null}
      {result.ok && result.data.length > 0 ? (
        <>
          {result.data.some((x) => x.dataMode === "recorded") ? <RecordedNotice /> : null}
          <Simulator assessments={result.data} initialPublicId={a ?? null} />
        </>
      ) : null}
    </PageShell>
  );
}
