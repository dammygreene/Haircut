/**
 * Persistence schema (06_DATA_MODEL.md, extended where the pipeline needs audit or idempotency columns).
 * Money and token quantities are NUMERIC; the API converts them to strings. Completed assessments
 * are immutable: a trigger installed by the custom migration rejects changes to their snapshots.
 */
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const pk = () => uuid("id").primaryKey().default(sql`gen_random_uuid()`);
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();

export const assets = pgTable(
  "assets",
  {
    id: pk(),
    network: text("network").notNull().default("solana"),
    mintAddress: text("mint_address").notNull(),
    name: text("name").notNull(),
    symbol: text("symbol").notNull(),
    decimals: smallint("decimals").notNull(),
    imageUrl: text("image_url"),
    coingeckoCoinId: text("coingecko_coin_id"),
    metadataSource: text("metadata_source").notNull(),
    metadataObservedAt: timestamp("metadata_observed_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("assets_network_mint_uq").on(t.network, t.mintAddress)],
);

/** One row per (asset, protocol market). Upserted by the refresh; history lives in refresh_runs. */
export const collateralListings = pgTable(
  "collateral_listings",
  {
    id: pk(),
    assetId: uuid("asset_id").notNull().references(() => assets.id),
    protocolName: text("protocol_name").notNull(),
    marketId: text("market_id").notNull(),
    status: text("status", {
      enum: ["VERIFIED_ACCEPTED", "WATCHLIST", "NOT_VERIFIED", "DELISTED_OR_DISABLED"],
    }).notNull(),
    /** Machine-readable reason, e.g. RESERVE_MAX_LTV_POSITIVE, RESERVE_MAX_LTV_ZERO, RESERVE_NOT_FOUND, SOURCE_FAILED, REVIEW_WATCHLIST. */
    reasonCode: text("reason_code").notNull(),
    /** Human reason that is shown beside the status. Never a guess. */
    reviewNote: text("review_note").notNull(),
    evidenceType: text("evidence_type").notNull(),
    evidenceUrl: text("evidence_url"),
    evidenceReference: text("evidence_reference"),
    /** Source timestamp when the provider exposes one; otherwise the check time. */
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    checkedAt: timestamp("checked_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("collateral_listings_uq").on(t.assetId, t.protocolName, t.marketId)],
);

/**
 * One row per (mint, runKey). Keyed by mint so that a run which fails before the asset row exists
 * (for example, the first provider call fails) is still recorded. asset_id is attached once known.
 */
export const refreshRuns = pgTable(
  "refresh_runs",
  {
    id: pk(),
    runKey: text("run_key").notNull(),
    mintAddress: text("mint_address").notNull(),
    assetId: uuid("asset_id").references(() => assets.id),
    dataMode: text("data_mode", { enum: ["live", "recorded"] }).notNull(),
    status: text("status", { enum: ["running", "succeeded", "incomplete", "failed"] }).notNull(),
    providerStatus: jsonb("provider_status").notNull(),
    errorCode: text("error_code"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("refresh_runs_mint_key_uq").on(t.mintAddress, t.runKey)],
);

export const marketSnapshots = pgTable(
  "market_snapshots",
  {
    id: pk(),
    assetId: uuid("asset_id").notNull().references(() => assets.id),
    assessmentId: uuid("assessment_id"),
    provider: text("provider").notNull(),
    endpoint: text("endpoint").notNull(),
    priceUsd: numeric("price_usd", { precision: 40, scale: 18 }),
    marketCapUsd: numeric("market_cap_usd", { precision: 40, scale: 6 }),
    fdvUsd: numeric("fdv_usd", { precision: 40, scale: 6 }),
    totalReserveUsd: numeric("total_reserve_usd", { precision: 40, scale: 6 }),
    volume24hUsd: numeric("volume_24h_usd", { precision: 40, scale: 6 }),
    observedAt: timestamp("observed_at", { withTimezone: true }),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull(),
  },
  (t) => [index("market_snapshots_asset_fetched_idx").on(t.assetId, t.fetchedAt)],
);

export const poolSnapshots = pgTable(
  "pool_snapshots",
  {
    id: pk(),
    assetId: uuid("asset_id").notNull().references(() => assets.id),
    assessmentId: uuid("assessment_id"),
    poolAddress: text("pool_address").notNull(),
    dexId: text("dex_id"),
    poolName: text("pool_name"),
    baseMint: text("base_mint"),
    quoteMint: text("quote_mint"),
    tokenPriceUsd: numeric("token_price_usd", { precision: 40, scale: 18 }),
    reserveInUsd: numeric("reserve_in_usd", { precision: 40, scale: 6 }),
    volume24hUsd: numeric("volume_24h_usd", { precision: 40, scale: 6 }),
    transactions24h: integer("transactions_24h"),
    poolCreatedAt: timestamp("pool_created_at", { withTimezone: true }),
    included: boolean("included").notNull(),
    exclusionCodes: jsonb("exclusion_codes").notNull(),
    observedAt: timestamp("observed_at", { withTimezone: true }),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    index("pool_snapshots_asset_fetched_idx").on(t.assetId, t.fetchedAt),
    index("pool_snapshots_pool_fetched_idx").on(t.poolAddress, t.fetchedAt),
  ],
);

/**
 * Immutable assessment versions. A new refresh creates a new row; existing rows never change
 * their inputs, results, hash or methodology version (enforced by trigger).
 */
export const assessments = pgTable(
  "assessments",
  {
    id: pk(),
    /** Opaque 10-char public ID used in URLs and in the memo payload. */
    publicId: text("public_id").notNull(),
    assetId: uuid("asset_id").notNull().references(() => assets.id),
    refreshRunId: uuid("refresh_run_id").notNull().references(() => refreshRuns.id),
    runKey: text("run_key").notNull(),
    status: text("status", { enum: ["complete", "incomplete", "failed"] }).notNull(),
    completeness: text("completeness", { enum: ["HIGH", "MEDIUM", "LOW"] }).notNull(),
    collateralStatus: text("collateral_status", {
      enum: ["VERIFIED_ACCEPTED", "WATCHLIST", "NOT_VERIFIED", "DELISTED_OR_DISABLED"],
    }).notNull(),
    dataMode: text("data_mode", { enum: ["live", "recorded"] }).notNull(),
    assessmentQuantity: numeric("assessment_quantity", { precision: 60, scale: 18 }).notNull(),
    outputMint: text("output_mint").notNull(),
    referencePriceUsd: numeric("reference_price_usd", { precision: 40, scale: 18 }),
    marketValueUsd: numeric("market_value_usd", { precision: 40, scale: 6 }),
    quoteOutputAmount: numeric("quote_output_amount", { precision: 60, scale: 18 }),
    quoteOutputUsd: numeric("quote_output_usd", { precision: 40, scale: 6 }),
    quoteProvider: text("quote_provider"),
    quoteObservedAt: timestamp("quote_observed_at", { withTimezone: true }),
    methodologyVersion: text("methodology_version").notNull(),
    canonicalizationVersion: text("canonicalization_version").notNull(),
    assessedAt: timestamp("assessed_at", { withTimezone: true }).notNull(),
    inputSnapshot: jsonb("input_snapshot").notNull(),
    resultSnapshot: jsonb("result_snapshot").notNull(),
    dataQuality: jsonb("data_quality").notNull(),
    reportHash: text("report_hash").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("assessments_public_id_uq").on(t.publicId),
    uniqueIndex("assessments_asset_run_uq").on(t.assetId, t.runKey),
    index("assessments_asset_created_idx").on(t.assetId, t.createdAt),
  ],
);

/**
 * Provider evidence captured by a refresh run, committed with the assessment (see
 * src/server/provenance). Rows are append-only: a trigger in 0002 rejects UPDATE and DELETE.
 */
export const providerEvidence = pgTable(
  "provider_evidence",
  {
    id: pk(),
    assessmentId: uuid("assessment_id").notNull().references(() => assessments.id),
    sequence: integer("sequence").notNull(),
    provider: text("provider").notNull(),
    host: text("host").notNull(),
    endpoint: text("endpoint").notNull(),
    requestFingerprint: text("request_fingerprint").notNull(),
    httpStatus: integer("http_status").notNull(),
    bodySha256: text("body_sha256").notNull(),
    body: text("body").notNull(),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull(),
    environment: text("environment").notNull(),
    ingestionSource: text("ingestion_source", { enum: ["live-http", "recorded-fixture", "test-transport"] }).notNull(),
    signingKey: text("signing_key").notNull(),
    signature: text("signature").notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("provider_evidence_assessment_seq_uq").on(t.assessmentId, t.sequence)],
);

export const assessmentScenarios = pgTable(
  "assessment_scenarios",
  {
    id: pk(),
    assessmentId: uuid("assessment_id").notNull().references(() => assessments.id),
    scenarioKey: text("scenario_key").notNull(),
    status: text("status", { enum: ["computed", "withheld", "unavailable"] }).notNull(),
    reason: text("reason"),
    priceShockPct: numeric("price_shock_pct", { precision: 20, scale: 8 }).notNull(),
    liquidityReductionPct: numeric("liquidity_reduction_pct", { precision: 20, scale: 8 }).notNull(),
    additionalImpactPct: numeric("additional_impact_pct", { precision: 20, scale: 8 }),
    recoveryUsd: numeric("recovery_usd", { precision: 40, scale: 6 }),
    recoveryPct: numeric("recovery_pct", { precision: 20, scale: 8 }),
    haircutPct: numeric("haircut_pct", { precision: 20, scale: 8 }),
    debtShortfallUsd: numeric("debt_shortfall_usd", { precision: 40, scale: 6 }),
    label: text("label").notNull(),
    assumptions: jsonb("assumptions").notNull(),
  },
  (t) => [uniqueIndex("assessment_scenarios_uq").on(t.assessmentId, t.scenarioKey)],
);

export const attestations = pgTable(
  "attestations",
  {
    id: pk(),
    assessmentId: uuid("assessment_id").notNull().references(() => assessments.id),
    cluster: text("cluster").notNull(),
    authorityPubkey: text("authority_pubkey").notNull(),
    memoPayload: text("memo_payload").notNull(),
    reportHash: text("report_hash").notNull(),
    transactionSignature: text("transaction_signature"),
    lastValidBlockHeight: bigint("last_valid_block_height", { mode: "number" }),
    slot: bigint("slot", { mode: "number" }),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    status: text("status", { enum: ["pending", "confirmed", "verified", "failed"] }).notNull(),
    verificationCheckedAt: timestamp("verification_checked_at", { withTimezone: true }),
    verificationDetail: jsonb("verification_detail"),
    errorCode: text("error_code"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("attestations_assessment_uq").on(t.assessmentId)],
);
