import { defineConfig } from "drizzle-kit";

// Migrations are generated from src/server/db/schema.ts and committed under ./drizzle.
// Applying them is an explicit step (`npm run db:migrate`); the app never mutates a
// production schema on startup.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/server/db/schema.ts",
  out: "./drizzle",
});
