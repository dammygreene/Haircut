/**
 * Curated asset and collateral-market registry. Only curated mints are analysed. Assets are not
 * discovered from pool listings, because pool presence is not evidence of anything.
 * Mints below were confirmed against the recorded Kamino reserve data in tests/fixtures/kamino.
 */

import type { ManualReview } from "@/domain/collateral";
import { SOLANA_MINTS } from "@/domain/methodology";

export interface CuratedAsset {
  mint: string;
  /** Used only to name the asset when the provider gives no metadata. */
  fallbackSymbol: string;
  role: "analysis" | "reference";
}

export const CURATED_ASSETS: readonly CuratedAsset[] = [
  { mint: SOLANA_MINTS.SOL, fallbackSymbol: "SOL", role: "analysis" },
  { mint: "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", fallbackSymbol: "PYUSD", role: "analysis" },
  { mint: "cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij", fallbackSymbol: "cbBTC", role: "analysis" },
  { mint: "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs", fallbackSymbol: "ETH", role: "analysis" },
  { mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", fallbackSymbol: "JUP", role: "analysis" },
  { mint: SOLANA_MINTS.USDC, fallbackSymbol: "USDC", role: "reference" },
] as const;

export interface CollateralMarketConfig {
  protocol: string;
  marketId: string;
  /** Official, human-checkable reference for the market. */
  documentationUrl: string;
}

export const COLLATERAL_MARKETS: readonly CollateralMarketConfig[] = [
  {
    protocol: "Kamino Lend",
    marketId: "7u3HeHxYDLhnCoErrtycNokbQYbWGzLs6JSDqGAv5PfF",
    documentationUrl: "https://docs.kamino.finance",
  },
];

/**
 * Manual review entries. Each one needs a note and a reviewer. No entries are added without a
 * source. The list is empty until a reviewed case exists.
 */
export const MANUAL_REVIEWS: Readonly<Record<string, ManualReview>> = {};

export function curatedAssetByMint(mint: string): CuratedAsset | undefined {
  return CURATED_ASSETS.find((a) => a.mint === mint);
}
