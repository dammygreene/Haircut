import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openPglite } from "@/server/db/client";
import { applyMigrations } from "@/server/db/migrate";
import { assessments, collateralListings } from "@/server/db/schema";
import { refreshAsset, type PipelineSources } from "@/server/pipeline/refresh";
import { CoinGeckoClient } from "@/server/providers/coingecko";
import { getQuoteOnly } from "@/server/providers/jupiter";
import { fetchKaminoReserves } from "@/server/collateral/kamino";
import { COLLATERAL_MARKETS } from "@/server/collateral/registry";
import { SOLANA_MINTS } from "@/domain/methodology";
import type { ManualReview } from "@/domain/collateral";
import { kaminoOverrideFetch, noSleep } from "./transport";

/**
 * The four collateral states (FR-05), each driven through the complete refresh pipeline.
 * Each run uses an in-memory database and recorded/test transports. Nothing here is live data.
 */

const SOL = SOLANA_MINTS.SOL;
const SOL_RESERVE_MINT = "So11111111111111111111111111111111111111112";

function sourcesWith(fetchImpl: typeof fetch, manualReviews?: Record<string, ManualReview>): PipelineSources {
  const cg = new CoinGeckoClient({ baseUrl: "https://recorded.invalid/api/v3", apiKey: "t", fetchImpl, sleep: noSleep, useCache: false });
  const jup = { baseUrl: "https://recorded.invalid/swap/v2", apiKey: "", fetchImpl, sleep: noSleep };
  return {
    mode: "recorded",
    coingecko: cg,
    quote: (a) => getQuoteOnly(jup, a),
    collateral: () => Promise.all(COLLATERAL_MARKETS.map((m) => fetchKaminoReserves({ protocol: m.protocol, marketId: m.marketId, fetchImpl, sleep: noSleep }))),
    manualReviews,
  };
}

async function run(sources: PipelineSources) {
  const h = await openPglite("memory://");
  await applyMigrations(h);
  const out = await refreshAsset(h.db, sources, { mint: SOL, runKey: `collateral-${Math.random()}` });
  if (out.kind !== "assessed") throw new Error("expected an assessment: " + JSON.stringify(out));
  const [assessment] = await h.db.select().from(assessments).where(eq(assessments.publicId, out.publicId));
  const listings = await h.db.select().from(collateralListings).where(eq(collateralListings.assetId, assessment!.assetId));
  await h.close();
  return { assessment: assessment!, listings };
}

describe("collateral states through the refresh pipeline", () => {
  it("VERIFIED_ACCEPTED: a reserve for the mint with maxLtv > 0", async () => {
    const { assessment, listings } = await run(sourcesWith(kaminoOverrideFetch((r) => r)));
    expect(assessment.collateralStatus).toBe("VERIFIED_ACCEPTED");
    const listing = listings[0];
    expect(listing?.status).toBe("VERIFIED_ACCEPTED");
    expect(listing?.reasonCode).toBe("RESERVE_MAX_LTV_POSITIVE");
    expect(listing?.evidenceReference).toBeTruthy();
    expect(listing?.checkedAt).toBeInstanceOf(Date);
    expect(listing?.evidenceUrl).toContain("api.kamino.finance");
  });

  it("DELISTED_OR_DISABLED: the market lists the mint but every reserve has maxLtv 0", async () => {
    const { assessment, listings } = await run(
      sourcesWith(kaminoOverrideFetch((r) => r.map((x) => (x.liquidityTokenMint === SOL_RESERVE_MINT ? { ...x, maxLtv: "0" } : x)))),
    );
    expect(assessment.collateralStatus).toBe("DELISTED_OR_DISABLED");
    expect(listings[0]?.status).toBe("DELISTED_OR_DISABLED");
    expect(listings[0]?.reasonCode).toBe("RESERVE_MAX_LTV_ZERO");
  });

  it("WATCHLIST: no reserve, and a curated manual review says watchlist", async () => {
    const review: ManualReview = { status: "WATCHLIST", note: "Under review (test).", reviewer: "test", checkedAt: "2026-12-03T00:00:00.000Z" };
    const { assessment, listings } = await run(
      sourcesWith(kaminoOverrideFetch((r) => r.filter((x) => x.liquidityTokenMint !== SOL_RESERVE_MINT)), { [SOL]: review }),
    );
    expect(assessment.collateralStatus).toBe("WATCHLIST");
    expect(listings[0]?.status).toBe("WATCHLIST");
    expect(listings[0]?.reasonCode).toBe("REVIEW_WATCHLIST");
  });

  it("NOT_VERIFIED (reserve not found): no reserve and no review never becomes acceptance", async () => {
    const { assessment, listings } = await run(
      sourcesWith(kaminoOverrideFetch((r) => r.filter((x) => x.liquidityTokenMint !== SOL_RESERVE_MINT))),
    );
    expect(assessment.collateralStatus).toBe("NOT_VERIFIED");
    expect(listings[0]?.status).toBe("NOT_VERIFIED");
    expect(listings[0]?.reasonCode).toBe("RESERVE_NOT_FOUND");
  });

  it("NOT_VERIFIED (source failed): an unavailable source is recorded and never read as acceptance", async () => {
    const { assessment, listings } = await run(
      sourcesWith(kaminoOverrideFetch(() => new Response("upstream down", { status: 503 }))),
    );
    expect(assessment.collateralStatus).toBe("NOT_VERIFIED");
    expect(listings[0]?.status).toBe("NOT_VERIFIED");
    expect(listings[0]?.reasonCode).toBe("SOURCE_FAILED");
  });
});
