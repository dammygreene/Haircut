import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/server/db/client";
import { simulateStored } from "@/server/simulate/run";
import { METHODOLOGY } from "@/domain/methodology";

/**
 * POST /api/simulate. Body: { publicId, priceShockPct, liquidityReductionPct } (percent strings).
 * Reruns the stored assessment's inputs through the risk engine. No provider calls, no writes.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PUBLIC_ID = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{10}$/;
const PERCENT = /^\d{1,3}(\.\d{1,4})?$/;

const Body = z.object({
  publicId: z.string().regex(PUBLIC_ID, "Assessment ID is not valid."),
  priceShockPct: z.string().regex(PERCENT, "Price shock must be a percentage from 0 to 100."),
  liquidityReductionPct: z.string().regex(PERCENT, "Liquidity reduction must be a percentage from 0 to 100."),
});

function fail(status: number, code: string, message: string, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ error: { code, message }, ...extra }, { status, headers: { "cache-control": "no-store" } });
}

export async function POST(request: Request) {
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return fail(400, "BAD_JSON", "Request body must be JSON.");
  }
  const parsed = Body.safeParse(json);
  if (!parsed.success) {
    return fail(400, "INVALID_INPUT", parsed.error.issues[0]?.message ?? "Invalid request.");
  }
  const max = Number(METHODOLOGY.limits.maxShockPct);
  if (Number(parsed.data.priceShockPct) > max || Number(parsed.data.liquidityReductionPct) > Number(METHODOLOGY.limits.maxLiquidityReductionPct)) {
    return fail(422, "OUT_OF_RANGE", "Values above 100% are outside the methodology limits.");
  }

  let outcome;
  try {
    const db = (await getDb()).db;
    outcome = await simulateStored(db, parsed.data);
  } catch {
    return fail(503, "DATA_UNAVAILABLE", "The assessment store could not be read. No simulation was run.");
  }
  switch (outcome.kind) {
    case "not_found":
      return fail(404, "NOT_FOUND", "No assessment matches this ID.");
    case "no_inputs":
      return fail(422, "NO_INPUTS", "This assessment has no stored inputs to simulate from.");
    case "invalid":
      return fail(422, "INVALID_STRESS", "The stress values could not be applied.", { issues: outcome.issues });
    case "ok":
      return NextResponse.json(
        {
          label: "SIMULATED",
          assessmentPublicId: outcome.assessmentPublicId,
          marketValueUsd: outcome.marketValueUsd,
          scenario: outcome.result,
          storedSevere: outcome.storedSevere,
          note: "Rerun of the stored inputs through the methodology. Illustrative. Not a forecast.",
        },
        { headers: { "cache-control": "no-store" } },
      );
  }
}
