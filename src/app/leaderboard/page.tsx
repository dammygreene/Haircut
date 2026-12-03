import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/badge";
import { NotAvailable } from "@/components/not-available";

export const metadata: Metadata = { title: "Leaderboard" };

export default function LeaderboardPage() {
  return (
    <>
      <PageHeader
        eyebrow="Verified collateral"
        title="Haircut leaderboard"
        description="Ranked by estimated severe haircut. The default view shows only assets with VERIFIED_ACCEPTED collateral status in the Kamino primary market."
      />
      <div className="mb-4 flex flex-wrap gap-2">
        <Badge tone="verified">Verified collateral</Badge>
        <Badge tone="live">Live data</Badge>
        <Badge tone="quote">Quote-based</Badge>
      </div>
      <div className="rounded-[var(--radius-card)] border border-border bg-surface-1 p-8">
        <NotAvailable reason="No assessments have been published. Run the refresh job with a CoinGecko key configured to populate this table." />
      </div>
    </>
  );
}
