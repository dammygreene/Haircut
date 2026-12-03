CREATE TABLE "provider_evidence" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"assessment_id" uuid NOT NULL,
	"sequence" integer NOT NULL,
	"provider" text NOT NULL,
	"host" text NOT NULL,
	"endpoint" text NOT NULL,
	"request_fingerprint" text NOT NULL,
	"http_status" integer NOT NULL,
	"body_sha256" text NOT NULL,
	"body" text NOT NULL,
	"fetched_at" timestamp with time zone NOT NULL,
	"environment" text NOT NULL,
	"ingestion_source" text NOT NULL,
	"signing_key" text NOT NULL,
	"signature" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "provider_evidence" ADD CONSTRAINT "provider_evidence_assessment_id_assessments_id_fk" FOREIGN KEY ("assessment_id") REFERENCES "public"."assessments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "provider_evidence_assessment_seq_uq" ON "provider_evidence" USING btree ("assessment_id","sequence");
--> statement-breakpoint
-- Provider evidence is append-only: captured bytes and signatures cannot be edited or removed.
CREATE OR REPLACE FUNCTION haircut_evidence_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'provider evidence is immutable' USING ERRCODE = 'check_violation';
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER provider_evidence_no_update BEFORE UPDATE ON provider_evidence FOR EACH ROW EXECUTE FUNCTION haircut_evidence_immutable();--> statement-breakpoint
CREATE TRIGGER provider_evidence_no_delete BEFORE DELETE ON provider_evidence FOR EACH ROW EXECUTE FUNCTION haircut_evidence_immutable();
