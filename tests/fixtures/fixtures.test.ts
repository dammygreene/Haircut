import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { z } from "zod";
import { tokenSchema, poolsListSchema, poolDetailSchema, ohlcvSchema, simplePriceSchema } from "@/server/providers/coingecko";
import { orderSchema } from "@/server/providers/jupiter";
import { reserveSchema } from "@/server/collateral/kamino";

/**
 * Strict fixture validation. Every recorded file must (1) match its pinned SHA-256, (2) be listed in
 * the manifest, and (3) parse with the same adapter schema the code uses for live responses. A fixture
 * that drifts from the adapter contract therefore fails here, not silently in a demo.
 */

const ROOT = join(process.cwd(), "tests/fixtures");
const manifest = JSON.parse(readFileSync(join(ROOT, "manifest.json"), "utf8")) as {
  recordedOn: string;
  hashAlgorithm: string;
  files: Record<string, { sha256: string; source: string; trimmed: boolean | string; schema: string }>;
};

const tradesSchema = z.object({ data: z.array(z.object({ id: z.string(), type: z.string() }).passthrough()) });
const reserveListSchema = z.array(reserveSchema);

const SCHEMAS: Record<string, z.ZodType> = {
  tokenSchema,
  poolsListSchema,
  poolDetailSchema,
  ohlcvSchema,
  simplePriceSchema,
  tradesSchema,
  orderSchema,
  reserveListSchema,
};

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

const onDisk = walk(ROOT)
  .map((p) => relative(ROOT, p).split("\\").join("/"))
  .filter((rel) => rel !== "manifest.json" && !rel.endsWith(".md") && !rel.endsWith(".test.ts"));

describe("recorded fixtures", () => {
  it("manifest covers exactly the files on disk (no unrecorded or missing fixtures)", () => {
    expect(manifest.hashAlgorithm).toBe("sha256");
    expect(manifest.recordedOn).toBe("2026-12-03");
    expect(Object.keys(manifest.files).sort()).toEqual([...onDisk].sort());
  });

  for (const [rel, entry] of Object.entries(manifest.files)) {
    it(`${rel}: SHA-256 matches the manifest`, () => {
      const digest = createHash("sha256").update(readFileSync(join(ROOT, rel))).digest("hex");
      expect(digest).toBe(entry.sha256);
    });

    it(`${rel}: parses with the adapter schema ${entry.schema}`, () => {
      const schema = SCHEMAS[entry.schema];
      expect(schema, `unknown schema ${entry.schema}`).toBeDefined();
      const body = JSON.parse(readFileSync(join(ROOT, rel), "utf8")) as unknown;
      const parsed = schema!.safeParse(body);
      if (!parsed.success) throw new Error(parsed.error.issues.slice(0, 3).map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
      expect(parsed.success).toBe(true);
    });

    it(`${rel}: states its provenance and trimming`, () => {
      expect(entry.source.length).toBeGreaterThan(10);
      expect(entry.trimmed === true || entry.trimmed === false || (typeof entry.trimmed === "string" && entry.trimmed.length > 0)).toBe(true);
    });
  }

  it("the Kamino fixture contains only reserves the classifier can read, and says it is partial", () => {
    const list = JSON.parse(readFileSync(join(ROOT, "kamino/reserves-metrics-main-market-partial.json"), "utf8")) as unknown[];
    expect(list.length).toBe(8);
    expect(readFileSync(join(ROOT, "kamino/README.md"), "utf8")).toMatch(/partial/i);
  });
});
