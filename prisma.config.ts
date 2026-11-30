import { config as loadEnv } from "dotenv";
import { defineConfig } from "prisma/config";

// Local development keeps its values in .env.local (never committed).
loadEnv({ path: [".env.local", ".env"], quiet: true });

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: {
    // The CLI (migrate deploy/diff) needs a direct, session-mode connection.
    // Set DIRECT_URL when DATABASE_URL points at a pooler; the app keeps DATABASE_URL.
    // Not `env()`: `prisma generate` (postinstall) must work without a database.
    url: process.env.DIRECT_URL || process.env.DATABASE_URL || "",
  },
});
