import "server-only";
import { eq } from "drizzle-orm";
import type { Db } from "@/server/db/client";
import { assessments } from "@/server/db/schema";
import { runRiskEngine, RiskInputError, type ScenarioResult } from "@/domain/engine";
import type { RiskInput } from "@/domain/types";

/**
 * Interactive stress: reruns the existing risk engine on the stored, immutable input bundle of one
 * assessment with a custom shock. No provider is called and nothing is written. The result is labelled
 * SIMULATED by the engine itself.
 */

export interface SimulationRequest {
  publicId: string;
  priceShockPct: string;
  liquidityReductionPct: string;
}

export type SimulationOutcome =
  | { kind: "ok"; result: ScenarioResult; marketValueUsd: string | null; assessmentPublicId: string; storedSevere: { recoveryUsd: string | null; haircutPct: string | null } | null }
  | { kind: "not_found" }
  | { kind: "no_inputs" }
  | { kind: "invalid"; issues: string[] };

export async function simulateStored(db: Db, req: SimulationRequest): Promise<SimulationOutcome> {
  const [row] = await db.select().from(assessments).where(eq(assessments.publicId, req.publicId)).limit(1);
  if (!row) return { kind: "not_found" };
  const riskInput = (row.inputSnapshot as { riskInput?: RiskInput } | null)?.riskInput;
  if (!riskInput) return { kind: "no_inputs" };

  const input: RiskInput = {
    ...riskInput,
    scenarios: [{ key: "custom", label: "Custom stress", priceShockPct: req.priceShockPct, liquidityReductionPct: req.liquidityReductionPct }],
  };
  try {
    const result = runRiskEngine(input);
    const severe = (row.resultSnapshot as { riskResult?: { scenarios?: ScenarioResult[] } } | null)?.riskResult?.scenarios?.find((s) => s.key === "severe");
    return {
      kind: "ok",
      result: result.scenarios[0]!,
      marketValueUsd: result.marketValueUsd,
      assessmentPublicId: row.publicId,
      storedSevere: severe ? { recoveryUsd: severe.recoveryUsd, haircutPct: severe.haircutPct } : null,
    };
  } catch (err) {
    if (err instanceof RiskInputError) return { kind: "invalid", issues: err.issues };
    throw err;
  }
}
