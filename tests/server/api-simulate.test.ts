import { describe, expect, it } from "vitest";
import { POST } from "@/app/api/simulate/route";

/** Input validation runs before the store is touched, so these need no database. */
function req(body: unknown, raw?: string): Request {
  return new Request("http://localhost/api/simulate", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: raw ?? JSON.stringify(body),
  });
}

describe("POST /api/simulate validation", () => {
  it("rejects malformed JSON", async () => {
    const res = await POST(req(null, "{not json"));
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("BAD_JSON");
  });

  it("rejects an assessment ID outside the public alphabet", async () => {
    const res = await POST(req({ publicId: "bad id", priceShockPct: "1", liquidityReductionPct: "1" }));
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("INVALID_INPUT");
  });

  it("rejects non-numeric or negative stress values", async () => {
    for (const v of ["abc", "-5", "1e3", ""]) {
      const res = await POST(req({ publicId: "ASKUELKG8G", priceShockPct: v, liquidityReductionPct: "1" }));
      expect(res.status).toBe(400);
    }
  });

  it("refuses values above the methodology limit of 100%", async () => {
    const res = await POST(req({ publicId: "ASKUELKG8G", priceShockPct: "150", liquidityReductionPct: "0" }));
    expect(res.status).toBe(422);
    expect((await res.json()).error.code).toBe("OUT_OF_RANGE");
  });

  it("responses are never cached", async () => {
    const res = await POST(req({ publicId: "bad id", priceShockPct: "1", liquidityReductionPct: "1" }));
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
});
