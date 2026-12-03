import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const root = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
  resolve: {
    alias: [
      // Only the "@/" source prefix, never scoped packages such as "@solana/web3.js".
      { find: /^@\//, replacement: `${root}src/` },
      // `server-only` throws outside the React server runtime; tests import server modules directly.
      { find: /^server-only$/, replacement: `${root}tests/stubs/server-only.ts` },
    ],
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
    // Database integration tests share one embedded PGlite data dir; keep them serial.
    fileParallelism: false,
    testTimeout: 30_000,
  },
});
