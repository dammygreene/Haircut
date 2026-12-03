-- Completed assessments are immutable (06_DATA_MODEL.md). Any attempt to change the
-- committed content of an assessment, or to delete it, is rejected by the database itself.
CREATE OR REPLACE FUNCTION haircut_assessment_immutable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'assessments are immutable: delete rejected' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.public_id IS DISTINCT FROM OLD.public_id
     OR NEW.asset_id IS DISTINCT FROM OLD.asset_id
     OR NEW.run_key IS DISTINCT FROM OLD.run_key
     OR NEW.status IS DISTINCT FROM OLD.status
     OR NEW.completeness IS DISTINCT FROM OLD.completeness
     OR NEW.collateral_status IS DISTINCT FROM OLD.collateral_status
     OR NEW.data_mode IS DISTINCT FROM OLD.data_mode
     OR NEW.assessment_quantity IS DISTINCT FROM OLD.assessment_quantity
     OR NEW.reference_price_usd IS DISTINCT FROM OLD.reference_price_usd
     OR NEW.market_value_usd IS DISTINCT FROM OLD.market_value_usd
     OR NEW.quote_output_amount IS DISTINCT FROM OLD.quote_output_amount
     OR NEW.quote_output_usd IS DISTINCT FROM OLD.quote_output_usd
     OR NEW.methodology_version IS DISTINCT FROM OLD.methodology_version
     OR NEW.canonicalization_version IS DISTINCT FROM OLD.canonicalization_version
     OR NEW.assessed_at IS DISTINCT FROM OLD.assessed_at
     OR NEW.input_snapshot IS DISTINCT FROM OLD.input_snapshot
     OR NEW.result_snapshot IS DISTINCT FROM OLD.result_snapshot
     OR NEW.data_quality IS DISTINCT FROM OLD.data_quality
     OR NEW.report_hash IS DISTINCT FROM OLD.report_hash THEN
    RAISE EXCEPTION 'assessments are immutable: create a new assessment version instead'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER assessments_immutable
  BEFORE UPDATE OR DELETE ON assessments
  FOR EACH ROW EXECUTE FUNCTION haircut_assessment_immutable();
--> statement-breakpoint
-- Scenario rows belong to an immutable assessment and may not be altered afterwards.
CREATE OR REPLACE FUNCTION haircut_scenario_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'assessment scenarios are immutable' USING ERRCODE = 'check_violation';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER assessment_scenarios_immutable
  BEFORE UPDATE OR DELETE ON assessment_scenarios
  FOR EACH ROW EXECUTE FUNCTION haircut_scenario_immutable();
