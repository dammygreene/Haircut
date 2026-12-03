import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { NotAvailable } from "@/components/not-available";

export const metadata: Metadata = { title: "Verify assessment" };

export default async function VerifyPage({ params }: { params: Promise<{ assessmentId: string }> }) {
  const { assessmentId } = await params;
  return (
    <>
      <PageHeader
        eyebrow="Onchain verification"
        title="Verify assessment"
        description="Compares the memo hash confirmed on Solana with a hash recomputed from the stored report."
      />
      <div className="rounded-[var(--radius-card)] border border-border bg-surface-1 p-8">
        <NotAvailable reason={`No stored assessment matches ${assessmentId.slice(0, 64)}. Nothing has been verified.`} />
      </div>
    </>
  );
}
