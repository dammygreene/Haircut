import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CollateralChip } from "@/components/collateral-chip";
import { Kpi, Panel } from "@/components/panel";
import { PageShell } from "@/components/page-shell";
import { ProvenanceChip } from "@/components/provenance-chip";
import { RecoveryChart, type RecoveryBar } from "@/components/recovery-chart";
import { EmptyState, ErrorState, RecordedNotice, StaleBanner } from "@/components/states";
import {
  ageLabel,
  attestationLabel,
  completenessLabel,
  dataLabel,
  formatPct,
  formatTimestamp,
  formatUsd,
  formatUsdCompact,
  freshness,
  headline,
  NA,
  quoteHaircutNumber,
  scenarioOf,
  type AssessmentSummary,
} from "@/lib/view-model";
import { loadDetail, loadLatestForMint, type AssessmentDetail } from "@/server/read/assessments";
import { readStore, staleMinutes } from "@/server/read/safe";

export const dynamic = "force-dynamic";

const MINT_PATTERN = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export async function generateMetadata({ params }: { params: Promise<{ mint: string }> }): Promise<Metadata> {
  const { mint } = await params;
  return { title: MINT_PATTERN.test(mint) ? "Asset assessment" : "Asset not found" };
}

export default async function AssetPage({ params }: { params: Promise<{ mint: string }> }) {
  const { mint } = await params;
  if (!MINT_PATTERN.test(mint)) {
    return (
      <PageShell eyebrow="Asset assessment" title="Invalid mint address" description="The address is not a valid Solana token mint.">
        <Panel>
          <EmptyState title="Check the address" body="A Solana mint is a base58 string of 32 to 44 characters. Choose an asset from the leaderboard instead." action={{ href: "/leaderboard", label: "Open the leaderboard" }} />
        </Panel>
      </PageShell>
    );
  }

  const latest = await readStore((db) => loadLatestForMint(db, mint));
  if (!latest.ok) {
    return (
      <PageShell eyebrow="Asset assessment" title="Assessment" description={`Mint ${mint}`}>
        <ErrorState message={latest.message} />
      </PageShell>
    );
  }
  if (!latest.data) {
    return (
      <PageShell eyebrow="Asset assessment" title="No assessment stored" description={`Mint ${mint}`}>
        <Panel>
          <EmptyState title="This asset has not been assessed" body="HAIRCUT has no stored assessment for this mint. Nothing is estimated in its place." action={{ href: "/leaderboard", label: "See assessed assets" }} />
        </Panel>
      </PageShell>
    );
  }

  const detail = await readStore((db) => loadDetail(db, latest.data!.publicId));
  if (!detail.ok) {
    return (
      <PageShell eyebrow="Asset assessment" title={latest.data.symbol} description={`Mint ${mint}`}>
        <ErrorState message={detail.message} />
      </PageShell>
    );
  }
  if (!detail.data) notFound();
  return <AssetBody d={detail.data} />;
}

function AssetBody({ d }: { d: AssessmentDetail }) {
  const a: AssessmentSummary = d.summary;
  const nowMs = Date.now();
  const stale = staleMinutes();
  const fresh = freshness(a.assessedAt, nowMs, stale);
  const complete = completenessLabel(a);
  const severe = scenarioOf(a, "severe");

  const bars: RecoveryBar[] = (["standard", "moderate", "severe"] as const).map((k) => {
    const s = scenarioOf(a, k);
    const quoteOnly = k === "standard" && a.quote.status === "ok";
    return {
      key: k,
      label: s?.name ?? k,
      tag: k === "standard" ? (quoteOnly ? "QUOTE-BASED" : "MODELLED · NO QUOTE") : "SIMULATED",
      recoveryPct: s?.status === "computed" ? s.recoveryPct : null,
      recoveryUsd: s?.recoveryUsd ?? null,
      reason: s?.status === "withheld" ? "Withheld" : s?.status === "unavailable" ? NA : null,
    };
  });

  return (
    <PageShell
      eyebrow="Asset assessment"
      title={`${a.symbol} · ${a.name}`}
      description={`Mint ${a.mint}. Methodology ${a.methodologyVersion}, canonicalisation ${a.canonicalizationVersion}.`}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <ProvenanceChip label={dataLabel(a.dataMode)} />
          {complete ? <ProvenanceChip label={complete} /> : null}
          {fresh === "stale" ? <ProvenanceChip label="STALE" /> : null}
          <ProvenanceChip label={attestationLabel(a.attestationState)} />
        </div>
      }
    >
      {a.dataMode === "recorded" ? <RecordedNotice /> : null}
      {fresh === "stale" ? <StaleBanner ageText={ageLabel(a.assessedAt, nowMs)} minutes={stale} /> : null}

      <p className="text-lg leading-relaxed text-text-primary md:text-xl">{headline(a)}</p>

      <section aria-label="Key figures" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Displayed value" value={formatUsd(a.marketValueUsd)} note={`${a.quantity} ${a.symbol} × ${formatUsd(a.referencePriceUsd, true)} reference`} chip={<ProvenanceChip label={dataLabel(a.dataMode)} />} />
        <Kpi
          label="Executable haircut"
          value={quoteHaircutNumber(a) === null ? NA : formatPct(String(quoteHaircutNumber(a)))}
          note={a.quote.status === "ok" ? `Quote recovers ${formatUsd(a.quote.recoveryUsd)}` : `Quote unavailable: ${a.quote.reasonCode ?? "no route"}`}
          chip={a.quote.status === "ok" ? <ProvenanceChip label="QUOTE-BASED" /> : undefined}
        />
        <Kpi
          label="Severe stress haircut"
          value={formatPct(severe?.haircutPct)}
          note={severe?.status === "computed" ? `Recovers ${formatUsd(severe.recoveryUsd)}` : `Scenario ${severe?.status ?? "missing"}`}
          chip={<ProvenanceChip label="SIMULATED" />}
        />
        <Kpi label="Pool depth proxy" value={formatUsdCompact(a.depth.proxyUsd)} note={`${a.depth.includedPoolCount} included, ${a.depth.excludedPoolCount} excluded`} />
      </section>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <Panel title="Recovery under stress" subtitle="Share of displayed value that would be recovered. The line at 100% is the displayed value, not a guarantee.">
          <RecoveryChart bars={bars} marketValueUsd={a.marketValueUsd} />
          {a.quote.status !== "ok" ? (
            <p className="mt-5 rounded-lg bg-surface-2 p-3 text-xs leading-relaxed text-text-secondary">
              No executable quote was available, so the standard case uses the pool-depth model. The reason is recorded: {a.quote.reasonMessage ?? a.quote.reasonCode ?? NA}.
            </p>
          ) : null}
        </Panel>

        <Panel title="Collateral status" subtitle="Whether lending markets accept this asset as collateral, and on what evidence.">
          <div className="space-y-4">
            <CollateralChip status={a.collateralStatus} />
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
              <dt className="text-text-muted">Protocol</dt>
              <dd className="text-text-primary">{a.collateralProtocol ?? NA}</dd>
              <dt className="text-text-muted">Max LTV</dt>
              <dd className="num text-text-primary">{a.collateralMaxLtv ? formatPct(String(Number(a.collateralMaxLtv) * 100), 0) : NA}</dd>
              <dt className="text-text-muted">Evidence</dt>
              <dd className="text-text-primary">{d.collateralMarkets.length} market{d.collateralMarkets.length === 1 ? "" : "s"} checked</dd>
            </dl>
            {d.collateralMarkets.map((c, i) => (
              <p key={i} className="border-t border-border pt-3 text-xs leading-relaxed text-text-secondary">
                {c.reviewNote}
                <span className="block text-text-muted">Checked {formatTimestamp(c.checkedAt)}</span>
              </p>
            ))}
          </div>
        </Panel>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <Panel
          title="Liquidity depth"
          subtitle={`${d.depthDefinition} Pools excluded from the measure are listed with the reason.`}
          aside={<ProvenanceChip label={dataLabel(a.dataMode)} />}
        >
          {a.dataMode === "recorded" ? <p className="mb-3 text-xs text-text-muted">Recorded data. Not a live pool reading.</p> : null}
          {d.pools.length === 0 ? (
            <EmptyState title="No pools were evaluated" body="The depth measure could not be formed. Nothing is substituted." />
          ) : (
            <ul className="divide-y divide-border">
              {d.pools.map((p) => (
                <li key={p.address} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{p.name ?? "Unnamed pool"}</p>
                      <p className="mono truncate text-[11px] text-text-muted">{p.dexId ?? "dex unknown"} · {p.address}</p>
                    </div>
                    <div className="text-right">
                      <p className="num text-sm font-semibold">{formatUsdCompact(p.reserveUsd)}</p>
                      <p className={p.included ? "text-[11px] font-semibold text-accent-strong" : "text-[11px] font-semibold text-warning"}>
                        {p.included ? "INCLUDED" : "EXCLUDED"}
                      </p>
                    </div>
                  </div>
                  {p.exclusionReasons.length > 0 ? <p className="mt-1 text-xs text-text-muted">{p.exclusionReasons.join(" · ")}</p> : null}
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Completeness and flags" subtitle="Why this assessment is or is not complete. Missing inputs are named, not hidden.">
          <div className="mb-4 flex flex-wrap gap-2">
            <ProvenanceChip label={a.status === "complete" ? "VERIFIED" : "INCOMPLETE"} />
            <span className="num self-center text-xs text-text-muted">Completeness {a.completeness}</span>
          </div>
          {a.completenessReasons.length === 0 && a.flags.length === 0 ? (
            <p className="text-sm text-text-secondary">No gaps recorded.</p>
          ) : (
            <ul className="space-y-2 text-sm text-text-secondary">
              {[...a.completenessReasons, ...a.flags].map((r) => (
                <li key={r} className="flex gap-2">
                  <span aria-hidden className="mt-2 size-1 shrink-0 rounded-full bg-warning" />
                  <span>{r}</span>
                </li>
              ))}
            </ul>
          )}
          {d.dataNotes.length > 0 ? (
            <ul className="mt-4 space-y-1 border-t border-border pt-4 text-xs text-text-muted">
              {d.dataNotes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          ) : null}
        </Panel>
      </div>

      <Panel
        title="Provenance and evidence"
        subtitle="Each provider response that fed this assessment, with its host, status, time and a fingerprint of the stored body."
        aside={
          <Link href={`/verify/${a.publicId}`} className="text-xs font-semibold text-accent-strong hover:underline">
            Verify onchain →
          </Link>
        }
      >
        {d.evidence.length === 0 ? (
          <EmptyState title="No evidence rows" body="This assessment has no stored provider evidence. Its inputs cannot be traced to a response." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead>
                <tr className="border-b border-border text-[10px] font-semibold tracking-[0.1em] text-text-muted uppercase">
                  <th scope="col" className="py-2 pr-3">#</th>
                  <th scope="col" className="py-2 pr-3">Provider</th>
                  <th scope="col" className="py-2 pr-3">Endpoint</th>
                  <th scope="col" className="py-2 pr-3">HTTP</th>
                  <th scope="col" className="py-2 pr-3">Fetched</th>
                  <th scope="col" className="py-2">Source</th>
                </tr>
              </thead>
              <tbody>
                {d.evidence.map((e) => (
                  <tr key={e.sequence} className="border-b border-border/60">
                    <td className="num py-2 pr-3 text-text-muted">{e.sequence}</td>
                    <td className="py-2 pr-3 text-text-primary">{e.provider}</td>
                    <td className="mono py-2 pr-3 text-text-secondary">{e.host}{e.endpoint}</td>
                    <td className="num py-2 pr-3">{e.httpStatus}</td>
                    <td className="num py-2 pr-3 text-text-secondary">{formatTimestamp(e.fetchedAt)}</td>
                    <td className="py-2"><ProvenanceChip label={e.ingestionSource === "recorded-fixture" ? "RECORDED" : "LIVE"} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel title="Assessment history" subtitle="Earlier assessments of this asset remain stored and unchanged.">
        <ul className="divide-y divide-border text-sm">
          {d.history.map((h) => (
            <li key={h.publicId} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
              <Link href={`/verify/${h.publicId}`} className="mono text-text-primary hover:text-accent-strong">{h.publicId}</Link>
              <span className="text-xs text-text-muted">{formatTimestamp(h.assessedAt)}</span>
              <div className="flex gap-2">
                <ProvenanceChip label={dataLabel(h.dataMode as "live" | "recorded")} />
                <ProvenanceChip label={h.status === "complete" ? "VERIFIED" : "INCOMPLETE"} />
              </div>
            </li>
          ))}
        </ul>
      </Panel>

      <p className="text-xs leading-relaxed text-text-muted">
        Assessment {a.publicId} · assessed {formatTimestamp(a.assessedAt)} · {a.evidenceCount} evidence rows. Figures are copied from the stored snapshot.
      </p>
    </PageShell>
  );
}
