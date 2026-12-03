import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Badge } from "@/components/badge";
import { CollateralChip } from "@/components/collateral-chip";
import { EmptyState, ErrorState, RecordedNotice, StaleBanner } from "@/components/states";
import { ProvenanceChip } from "@/components/provenance-chip";
import { HaircutBar, RecoveryChart } from "@/components/recovery-chart";
import { Kpi, Panel } from "@/components/panel";
import { LeaderboardTable } from "@/components/leaderboard-table";
import { Simulator } from "@/components/simulator";
import type { AssessmentSummary } from "@/lib/view-model";

const base: AssessmentSummary = {
  publicId: "ASKUELKG8G",
  mint: "So11111111111111111111111111111111111111112",
  symbol: "SOL",
  name: "Wrapped SOL",
  assessedAt: "2026-12-03T11:30:00Z",
  status: "incomplete",
  completeness: "MEDIUM",
  completenessReasons: [],
  collateralStatus: "VERIFIED_ACCEPTED",
  collateralProtocol: "Kamino Lend",
  collateralMaxLtv: "0.74",
  dataMode: "recorded",
  quantity: "1537.634074473",
  referencePriceUsd: "65.0349791671",
  marketValueUsd: "100000.000000",
  quote: { status: "unavailable", reasonCode: "NOT_FOUND", reasonMessage: null, recoveryUsd: null, haircutPct: null, priceImpactPct: null, routeLabels: [] },
  scenarios: [
    { key: "severe", name: "Severe", status: "computed", priceShockPct: "25", liquidityReductionPct: "50", recoveryUsd: "74558.923361", recoveryPct: "74.5589", haircutPct: "25.4411", baseSource: "MODEL_NO_QUOTE", reason: null, assumptions: [] },
  ],
  depth: { proxyUsd: "17003847.7308", poolName: null, sharePct: null, includedPoolCount: 1, excludedPoolCount: 2 },
  flags: [],
  attestationState: "NOT_PUBLISHED",
  evidenceCount: 6,
  methodologyVersion: "0.1.0",
  canonicalizationVersion: "haircut-canon-2",
};

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ");

describe("labels render with their meaning", () => {
  it("every provenance chip carries its definition as a tooltip", () => {
    const html = renderToStaticMarkup(<ProvenanceChip label="RECORDED" />);
    expect(html).toContain("RECORDED");
    expect(html).toContain("Not live market information");
  });

  it("collateral status uses plain wording, not the raw code only", () => {
    const html = renderToStaticMarkup(<CollateralChip status="WATCHLIST" />);
    expect(html).toContain("Watchlist");
    expect(html).toContain("curated manual review");
  });

  it("the badge component applies the uppercase label style", () => {
    expect(renderToStaticMarkup(<Badge tone="simulated">Simulated</Badge>)).toContain("uppercase");
  });
});

describe("states: empty, error, stale, recorded", () => {
  it("empty state says what to do next", () => {
    const html = renderToStaticMarkup(<EmptyState title="Nothing yet" body="Seed data." action={{ href: "/", label: "Overview" }} />);
    expect(text(html)).toContain("Nothing yet");
    expect(html).toContain('href="/"');
  });

  it("error state never presents values in place of missing data", () => {
    const html = renderToStaticMarkup(<ErrorState message="The assessment store could not be read." />);
    expect(html).toContain('role="alert"');
    expect(text(html)).toContain("No values are shown in place of the missing data.");
  });

  it("stale banner names the age and the window", () => {
    const html = renderToStaticMarkup(<StaleBanner ageText="9 h ago" minutes={180} />);
    expect(text(html)).toMatch(/STALE snapshot\. Assessed 9 h ago, beyond the 180-minute/);
  });

  it("recorded notice says it is not market information", () => {
    expect(text(renderToStaticMarkup(<RecordedNotice />))).toMatch(/not from live market feeds/);
  });
});

describe("data visualisation never draws a missing value as a bar", () => {
  it("the recovery chart draws missing values as an empty labelled slot", () => {
    const html = renderToStaticMarkup(
      <RecoveryChart
        marketValueUsd="100000"
        bars={[
          { key: "standard", label: "Standard", tag: "MODELLED", recoveryPct: null, recoveryUsd: null, reason: "Withheld" },
          { key: "severe", label: "Severe", tag: "SIMULATED", recoveryPct: "74.5589", recoveryUsd: "74558.92" },
        ]}
      />,
    );
    expect(text(html)).toContain("Withheld");
    expect(html).toContain("border-dashed");
    expect(html).toContain("width:74.5589%");
    expect(html).toMatch(/aria-label="Estimated recovery/);
  });

  it("the haircut bar shows Not available rather than 0.0%", () => {
    expect(text(renderToStaticMarkup(<HaircutBar pct={null} />))).toContain("Not available");
    expect(renderToStaticMarkup(<HaircutBar pct={null} />)).not.toContain("0.0%");
  });

  it("clamps the bar width to the 0–100% scale", () => {
    expect(renderToStaticMarkup(<HaircutBar pct={140} />)).toContain("width:100%");
  });
});

describe("leaderboard table", () => {
  it("shows the collateral status, severe stress and depth from the stored summary", () => {
    const html = renderToStaticMarkup(<LeaderboardTable rows={[base]} nowMs={Date.parse("2026-12-03T12:00:00Z")} staleMinutes={180} />);
    const t = text(html);
    expect(t).toContain("Verified accepted");
    expect(t).toContain("25.4%");
    expect(t).toContain("$17M");
    expect(t).toContain("Not available: NOT_FOUND");
    expect(t).toContain("RECORDED");
    expect(t).toContain("INCOMPLETE");
    expect(t).toContain("Assessed 30 min ago");
    expect(html).toContain('href="/assets/So11111111111111111111111111111111111111112"');
  });

  it("marks a stale row with the STALE label", () => {
    const html = renderToStaticMarkup(<LeaderboardTable rows={[{ ...base, assessedAt: "2026-12-01T00:00:00Z" }]} nowMs={Date.parse("2026-12-03T12:00:00Z")} staleMinutes={180} />);
    expect(text(html)).toContain("STALE");
  });
});

describe("panels", () => {
  it("renders titles, subtitles and KPI values without a fabricated default", () => {
    const html = renderToStaticMarkup(
      <Panel title="Block" subtitle="Sub">
        <Kpi label="Median" value="Not available" />
      </Panel>,
    );
    expect(text(html)).toContain("Block");
    expect(text(html)).toContain("Not available");
  });
});

describe("simulator component (server render, before any request)", () => {
  it("renders controls and the SIMULATED result region for stored assessments", () => {
    const html = renderToStaticMarkup(<Simulator assessments={[base]} initialPublicId="ASKUELKG8G" />);
    const t = text(html);
    expect(t).toContain("Stress controls");
    expect(t).toContain("Price shock");
    expect(t).toContain("Liquidity reduction");
    expect(t).toContain("Simulated");
    expect(t).toContain("Choose an asset to start");
    expect(t).toContain("illustrative");
  });

  it("renders nothing when there are no assessments", () => {
    expect(renderToStaticMarkup(<Simulator assessments={[]} initialPublicId={null} />)).toBe("");
  });
});
