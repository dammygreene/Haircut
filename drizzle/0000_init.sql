CREATE TABLE "assessment_scenarios" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"assessment_id" uuid NOT NULL,
	"scenario_key" text NOT NULL,
	"status" text NOT NULL,
	"reason" text,
	"price_shock_pct" numeric(20, 8) NOT NULL,
	"liquidity_reduction_pct" numeric(20, 8) NOT NULL,
	"additional_impact_pct" numeric(20, 8),
	"recovery_usd" numeric(40, 6),
	"recovery_pct" numeric(20, 8),
	"haircut_pct" numeric(20, 8),
	"debt_shortfall_usd" numeric(40, 6),
	"label" text NOT NULL,
	"assumptions" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "assessments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"public_id" text NOT NULL,
	"asset_id" uuid NOT NULL,
	"refresh_run_id" uuid NOT NULL,
	"run_key" text NOT NULL,
	"status" text NOT NULL,
	"completeness" text NOT NULL,
	"collateral_status" text NOT NULL,
	"data_mode" text NOT NULL,
	"assessment_quantity" numeric(60, 18) NOT NULL,
	"output_mint" text NOT NULL,
	"reference_price_usd" numeric(40, 18),
	"market_value_usd" numeric(40, 6),
	"quote_output_amount" numeric(60, 18),
	"quote_output_usd" numeric(40, 6),
	"quote_provider" text,
	"quote_observed_at" timestamp with time zone,
	"methodology_version" text NOT NULL,
	"canonicalization_version" text NOT NULL,
	"assessed_at" timestamp with time zone NOT NULL,
	"input_snapshot" jsonb NOT NULL,
	"result_snapshot" jsonb NOT NULL,
	"data_quality" jsonb NOT NULL,
	"report_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "assets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"network" text DEFAULT 'solana' NOT NULL,
	"mint_address" text NOT NULL,
	"name" text NOT NULL,
	"symbol" text NOT NULL,
	"decimals" smallint NOT NULL,
	"image_url" text,
	"coingecko_coin_id" text,
	"metadata_source" text NOT NULL,
	"metadata_observed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "attestations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"assessment_id" uuid NOT NULL,
	"cluster" text NOT NULL,
	"authority_pubkey" text NOT NULL,
	"memo_payload" text NOT NULL,
	"report_hash" text NOT NULL,
	"transaction_signature" text,
	"last_valid_block_height" bigint,
	"slot" bigint,
	"submitted_at" timestamp with time zone,
	"confirmed_at" timestamp with time zone,
	"status" text NOT NULL,
	"verification_checked_at" timestamp with time zone,
	"verification_detail" jsonb,
	"error_code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "collateral_listings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"asset_id" uuid NOT NULL,
	"protocol_name" text NOT NULL,
	"market_id" text NOT NULL,
	"status" text NOT NULL,
	"reason_code" text NOT NULL,
	"review_note" text NOT NULL,
	"evidence_type" text NOT NULL,
	"evidence_url" text,
	"evidence_reference" text,
	"verified_at" timestamp with time zone,
	"checked_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "market_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"asset_id" uuid NOT NULL,
	"assessment_id" uuid,
	"provider" text NOT NULL,
	"endpoint" text NOT NULL,
	"price_usd" numeric(40, 18),
	"market_cap_usd" numeric(40, 6),
	"fdv_usd" numeric(40, 6),
	"total_reserve_usd" numeric(40, 6),
	"volume_24h_usd" numeric(40, 6),
	"observed_at" timestamp with time zone,
	"fetched_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pool_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"asset_id" uuid NOT NULL,
	"assessment_id" uuid,
	"pool_address" text NOT NULL,
	"dex_id" text,
	"pool_name" text,
	"base_mint" text,
	"quote_mint" text,
	"token_price_usd" numeric(40, 18),
	"reserve_in_usd" numeric(40, 6),
	"volume_24h_usd" numeric(40, 6),
	"transactions_24h" integer,
	"pool_created_at" timestamp with time zone,
	"included" boolean NOT NULL,
	"exclusion_codes" jsonb NOT NULL,
	"observed_at" timestamp with time zone,
	"fetched_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "refresh_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_key" text NOT NULL,
	"mint_address" text NOT NULL,
	"asset_id" uuid,
	"data_mode" text NOT NULL,
	"status" text NOT NULL,
	"provider_status" jsonb NOT NULL,
	"error_code" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "assessment_scenarios" ADD CONSTRAINT "assessment_scenarios_assessment_id_assessments_id_fk" FOREIGN KEY ("assessment_id") REFERENCES "public"."assessments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessments" ADD CONSTRAINT "assessments_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessments" ADD CONSTRAINT "assessments_refresh_run_id_refresh_runs_id_fk" FOREIGN KEY ("refresh_run_id") REFERENCES "public"."refresh_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attestations" ADD CONSTRAINT "attestations_assessment_id_assessments_id_fk" FOREIGN KEY ("assessment_id") REFERENCES "public"."assessments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collateral_listings" ADD CONSTRAINT "collateral_listings_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "market_snapshots" ADD CONSTRAINT "market_snapshots_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pool_snapshots" ADD CONSTRAINT "pool_snapshots_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refresh_runs" ADD CONSTRAINT "refresh_runs_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "assessment_scenarios_uq" ON "assessment_scenarios" USING btree ("assessment_id","scenario_key");--> statement-breakpoint
CREATE UNIQUE INDEX "assessments_public_id_uq" ON "assessments" USING btree ("public_id");--> statement-breakpoint
CREATE UNIQUE INDEX "assessments_asset_run_uq" ON "assessments" USING btree ("asset_id","run_key");--> statement-breakpoint
CREATE INDEX "assessments_asset_created_idx" ON "assessments" USING btree ("asset_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "assets_network_mint_uq" ON "assets" USING btree ("network","mint_address");--> statement-breakpoint
CREATE UNIQUE INDEX "attestations_assessment_uq" ON "attestations" USING btree ("assessment_id");--> statement-breakpoint
CREATE UNIQUE INDEX "collateral_listings_uq" ON "collateral_listings" USING btree ("asset_id","protocol_name","market_id");--> statement-breakpoint
CREATE INDEX "market_snapshots_asset_fetched_idx" ON "market_snapshots" USING btree ("asset_id","fetched_at");--> statement-breakpoint
CREATE INDEX "pool_snapshots_asset_fetched_idx" ON "pool_snapshots" USING btree ("asset_id","fetched_at");--> statement-breakpoint
CREATE INDEX "pool_snapshots_pool_fetched_idx" ON "pool_snapshots" USING btree ("pool_address","fetched_at");--> statement-breakpoint
CREATE UNIQUE INDEX "refresh_runs_mint_key_uq" ON "refresh_runs" USING btree ("mint_address","run_key");