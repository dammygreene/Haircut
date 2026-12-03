import type { Metadata } from "next";
import { CheckCircle2, CircleDashed, XCircle } from "lucide-react";
import { PageShell } from "@/components/page-shell";
import { Panel } from "@/components/panel";
import { ProvenanceChip } from "@/components/provenance-chip";
import { EmptyState, ErrorState, RecordedNotice } from "@/components/states";
import { attestationLabel, dataLabel, formatTimestamp, NA } from "@/lib/view-model";
import { loadDetail } from "@/server/read/assessments";
import { readStore } from "@/server/read/safe";

export const metadata: Metadata = { title: "Verify assessment" };
export const dynamic = "force-dynamic";

const ID_PATTERN = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{10}$/;

export default async function VerifyPage({ params }: { params: Promise<{ assessmentId: string }> }) {
  const { assessmentId } = await params;
  const shown = assessmentId.slice(0, 24);
  if (!ID_PATTERN.test(assessmentId)) {
    return (
      <PageShell eyebrow="Onchain verification" title="Verify assessment" description="Compares the memo hash confirmed on Solana with a hash recomputed from the stored report.">
        <Panel>
          <EmptyState title="Not a valid assessment ID" body="Assessment IDs are ten characters from the public alphabet. Nothing has been verified." action={{ href: "/leaderboard", label: "Browse assessments" }} />
        </Panel>
      </PageShell>
    );
  }
  const res = await readStore((db) => loadDetail(db, assessmentId));
  if (!res.ok) {
    return (
      <PageShell eyebrow="Onchain verification" title="Verify assessment" description={`Assessment ${shown}`}>
        <ErrorState message={res.message} />
      </PageShell>
    );
  }
  if (!res.data) {
    return (
      <PageShell eyebrow="Onchain verification" title="Verify assessment" description={`Assessment ${shown}`}>
        <Panel>
          <EmptyState title="No stored assessment matches this ID" body="Nothing has been verified. Check the ID on the asset page." action={{ href: "/leaderboard", label: "Browse assessments" }} />
        </Panel>
      </PageShell>
    );
  }

  const d = res.data;
  const att = d.attestation;
  const verified = att.state === "ONCHAIN VERIFIED";
  const StateIcon = verified ? CheckCircle2 : att.state === "FAILED" ? XCircle : CircleDashed;
  const tone = verified ? "text-accent-strong" : att.state === "FAILED" ? "text-danger" : "text-text-muted";

  return (
    <PageShell
      eyebrow="Onchain verification"
      title={`Verify ${d.summary.symbol} · ${d.summary.publicId}`}
      description="Compares the memo hash confirmed on Solana with a hash recomputed from the stored report. A check that cannot run is reported as not run."
      actions={<ProvenanceChip label={attestationLabel(att.state)} />}
    >
      {d.summary.dataMode === "recorded" ? <RecordedNotice /> : null}

      <Panel>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <StateIcon className={`size-10 shrink-0 ${tone}`} aria-hidden />
          <div className="min-w-0">
            <p className={`text-xl font-semibold ${tone}`}>
              {verified ? "Report hash verified on Solana" : att.state === "FAILED" ? "Verification failed" : att.state === "PENDING" ? "Attestation pending" : "Not published onchain"}
            </p>
            <p className="mt-1 text-sm text-text-secondary">
              {verified
                ? "The memo confirmed on Solana matches the hash recomputed from this stored report."
                : att.state === "NOT_PUBLISHED"
                  ? "No Solana memo exists for this assessment. The stored report is unchanged and can still be checked by hash."
                  : "See the checks below for the reason."}
            </p>
          </div>
        </div>
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Report hash" subtitle="SHA-256 of the canonical report. Stored at assessment time, never edited.">
          <p className="mono break-all rounded-lg bg-surface-2 p-3 text-xs text-text-primary">{d.reportHash}</p>
          <p className="mt-3 flex items-center gap-2 text-sm">
            Recomputed from stored snapshot:
            <span className={d.reportHashCheck === "matches" ? "font-semibold text-accent-strong" : "font-semibold text-danger"}>
              {d.reportHashCheck === "matches" ? "MATCHES" : "MISMATCH"}
            </span>
          </p>
        </Panel>
        <Panel title="Onchain record" subtitle="Where the memo was confirmed, if it was.">
          <dl className="grid grid-cols-[7rem_1fr] gap-x-4 gap-y-3 text-sm">
            <dt className="text-text-muted">Cluster</dt>
            <dd>{att.cluster ?? NA}</dd>
            <dt className="text-text-muted">Transaction</dt>
            <dd className="mono break-all text-xs">{att.transactionSignature ?? NA}</dd>
            <dt className="text-text-muted">Slot</dt>
            <dd className="num">{att.slot ?? NA}</dd>
            <dt className="text-text-muted">Confirmed</dt>
            <dd>{formatTimestamp(att.confirmedAt)}</dd>
            <dt className="text-text-muted">Last checked</dt>
            <dd>{formatTimestamp(att.verificationCheckedAt)}</dd>
          </dl>
        </Panel>
      </div>

      <Panel title="Verification checks" subtitle="Each check is run against the stored record. A check that did not run says so.">
        {att.checks.length === 0 ? (
          <EmptyState title="No checks have run" body="Checks run when an attestation is published and verified. Until then, no onchain claim is made." />
        ) : (
          <ul className="divide-y divide-border">
            {att.checks.map((c) => (
              <li key={c.name} className="flex items-start justify-between gap-4 py-3 first:pt-0 last:pb-0">
                <div>
                  <p className="text-sm font-medium">{c.name}</p>
                  <p className="text-xs text-text-muted">{c.detail}</p>
                </div>
                <span className={c.ok ? "text-xs font-semibold text-accent-strong" : "text-xs font-semibold text-danger"}>{c.ok ? "PASS" : "FAIL"}</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title="How this check works" subtitle="Nothing here is trusted because the page says so.">
        <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed text-text-secondary">
          <li>The stored report is canonicalised and hashed again on this server.</li>
          <li>The Solana transaction is read back and its memo is parsed as HAIRCUT v1: short ID and digest.</li>
          <li>The memo digest must equal both the stored report hash and the recomputed hash.</li>
          <li>The fee-payer signature on the transaction is verified against its message.</li>
        </ol>
        <p className="mt-4 text-xs text-text-muted">
          Assessment provenance: {dataLabel(d.summary.dataMode)}. Methodology {d.summary.methodologyVersion}.
        </p>
      </Panel>
    </PageShell>
  );
}
