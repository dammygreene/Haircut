import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { NotAvailable } from "@/components/not-available";

export const metadata: Metadata = { title: "Asset assessment" };

const MINT_PATTERN = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export default async function AssetPage({ params }: { params: Promise<{ mint: string }> }) {
  const { mint } = await params;
  const valid = MINT_PATTERN.test(mint);
  return (
    <>
      <PageHeader eyebrow="Asset assessment" title="Asset" description={valid ? `Mint ${mint}` : "The address is not a valid Solana mint."} />
      <div className="rounded-[var(--radius-card)] border border-border bg-surface-1 p-8">
        <NotAvailable
          reason={valid ? "No assessment is stored for this mint yet." : "Enter a valid Solana token mint address."}
        />
      </div>
    </>
  );
}
