import "server-only";
import { z } from "zod";
import { APP_ENVS } from "@/lib/env/app-env";

/**
 * The backoffice's environment, validated once. A missing or malformed value
 * stops the app: `instrumentation.ts` reads it when the server starts, and every
 * page that imports it fails the build instead of rendering with a wrong value.
 *
 * Add new variables here, to `.env.example` (placeholder only) and to the table
 * in `README.md`, in the same PR.
 */
const emptyToUndefined = <T extends z.ZodType>(schema: T) =>
  z.preprocess((v) => (v === "" ? undefined : v), schema);

export const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    /** local | preview | production (guide A6). Drives the environment badge. */
    APP_ENV: z.enum(APP_ENVS),
    /** This backoffice's own address, e.g. http://localhost:3200. */
    APP_URL: z.url({ protocol: /^https?$/ }),
    /** The backoffice's own database (never Klecx's). */
    DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//, "must be a postgres:// connection string"),
    /** Signs the backoffice's session cookies. At least 32 characters, one per environment. */
    BETTER_AUTH_SECRET: z.string().min(32),
    /** Invitation and sign-in emails. Optional locally (emails are printed instead). */
    RESEND_API_KEY: emptyToUndefined(z.string().startsWith("re_").optional()),
    EMAIL_FROM: emptyToUndefined(z.string().min(3).optional()),
    /** Sign-in rate limits. Optional locally (kept in memory instead). */
    UPSTASH_REDIS_REST_URL: emptyToUndefined(z.url({ protocol: /^https$/ }).optional()),
    UPSTASH_REDIS_REST_TOKEN: emptyToUndefined(z.string().min(10).optional()),
    /** Comma-separated email domains staff may use ("vyraxity.com,klecx.com"). Empty = any. */
    ALLOWED_ADMIN_EMAIL_DOMAINS: emptyToUndefined(z.string().optional()).transform((v) =>
      (v ?? "")
        .split(",")
        .map((d) => d.trim().toLowerCase().replace(/^@/, ""))
        .filter(Boolean)
    ),
    /** "false" turns off the breached-password check (on by default, off under Jest). */
    PWNED_PASSWORD_CHECK: emptyToUndefined(z.enum(["true", "false"]).optional()),
    LOG_LEVEL: emptyToUndefined(
      z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).optional()
    ),
  })
  .superRefine((env, ctx) => {
    // A deployed backoffice is only reached over HTTPS (HSTS, secure cookies from Step 1.2).
    if (env.APP_ENV !== "local" && !env.APP_URL.startsWith("https://")) {
      ctx.addIssue({
        code: "custom",
        path: ["APP_URL"],
        message: `must start with https:// when APP_ENV is ${env.APP_ENV}`,
      });
    }
    // Deployed environments send real emails and share rate limits between instances.
    if (env.APP_ENV !== "local") {
      for (const key of [
        "RESEND_API_KEY",
        "EMAIL_FROM",
        "UPSTASH_REDIS_REST_URL",
        "UPSTASH_REDIS_REST_TOKEN",
      ] as const) {
        if (!env[key]) {
          ctx.addIssue({ code: "custom", path: [key], message: `is required when APP_ENV is ${env.APP_ENV}` });
        }
      }
    }
  });

export type Env = z.infer<typeof envSchema>;

/** Parses `source` (process.env by default); throws a readable error naming every bad variable. */
export function parseEnv(source: Record<string, string | undefined> = process.env): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const lines = result.error.issues.map((i) => `  - ${i.path.join(".") || "(env)"}: ${i.message}`);
    throw new Error(
      `Invalid environment (see .env.example and README.md):\n${lines.join("\n")}`
    );
  }
  return result.data;
}

let cached: Env | undefined;

/** The validated environment (parsed on first use). */
export function getEnv(): Env {
  cached ??= parseEnv();
  return cached;
}

/** Tests that change `process.env` call this so the next `getEnv()` reads it again. */
export function resetEnvForTests() {
  cached = undefined;
}
