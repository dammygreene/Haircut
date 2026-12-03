import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/badge";
import { NotAvailable } from "@/components/not-available";

export const metadata: Metadata = { title: "Simulator" };

export default function SimulatorPage() {
  return (
    <>
      <PageHeader
        eyebrow="Stress simulation"
        title="Stress simulator"
        description="Apply a price shock and a liquidity reduction to an assessed asset. Results are SIMULATED and are not forecasts."
      />
      <Badge tone="simulated">Simulated</Badge>
      <div className="mt-4 rounded-[var(--radius-card)] border border-border bg-surface-1 p-8">
        <NotAvailable reason="The simulator needs a stored assessment to start from. Refresh data to enable it." />
      </div>
    </>
  );
}
