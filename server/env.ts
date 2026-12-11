import "server-only";
import { z } from "zod";
import { APP_ENVS } from "@/lib/env/app-env";
import { KLECX_AUDIENCES, klecxAudienceFor } from "@/lib/klecx/audience";
import { signingKeyProblem } from "@/lib/klecx/signing-key";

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
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
    /** local | preview | production (guide A6). Drives the environment badge. */
    APP_ENV: z.enum(APP_ENVS),
    /** This backoffice's own address, e.g. http://localhost:3200. */
    APP_URL: z.url({ protocol: /^https?$/ }),
    /** The backoffice's own database (never Klecx's). */
    DATABASE_URL: z
      .string()
      .regex(/^postgres(ql)?:\/\//, "must be a postgres:// connection string"),
    /** Signs the backoffice's session cookies. At least 32 characters, one per environment. */
    BETTER_AUTH_SECRET: z.string().min(32),
    /** Invitation and sign-in emails. Optional locally (emails are printed instead). */
    RESEND_API_KEY: emptyToUndefined(z.string().startsWith("re_").optional()),
    EMAIL_FROM: emptyToUndefined(z.string().min(3).optional()),
    /** Sign-in rate limits. Optional locally (kept in memory instead). */
    UPSTASH_REDIS_REST_URL: emptyToUndefined(
      z.url({ protocol: /^https$/ }).optional()
    ),
    UPSTASH_REDIS_REST_TOKEN: emptyToUndefined(z.string().min(10).optional()),
    /** Comma-separated email domains staff may use ("vyraxity.com,klecx.com"). Empty = any. */
    ALLOWED_ADMIN_EMAIL_DOMAINS: emptyToUndefined(
      z.string().optional()
    ).transform((v) =>
      (v ?? "")
        .split(",")
        .map((d) => d.trim().toLowerCase().replace(/^@/, ""))
        .filter(Boolean)
    ),
    /** "false" turns off the breached-password check (on by default, off under Jest). */
    PWNED_PASSWORD_CHECK: emptyToUndefined(
      z.enum(["true", "false"]).optional()
    ),
    LOG_LEVEL: emptyToUndefined(
      z
        .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
        .optional()
    ),
    // ── Klecx's admin API (Step 2.2, guide A2). All optional: without them the
    // console runs and Admin → Connection says "not configured". ─────────────
    /** The Klecx this backoffice manages, e.g. https://dev.klecx.com. */
    KLECX_API_URL: emptyToUndefined(z.url({ protocol: /^https?$/ }).optional()),
    /** The audience the tokens are for: klecx-local | klecx-preview | klecx-production (must match APP_ENV). */
    KLECX_AUDIENCE: emptyToUndefined(z.enum(KLECX_AUDIENCES).optional()),
    /** The private Ed25519 JWK that signs admin tokens (from Klecx's scripts/generate-signing-key.mjs). */
    BACKOFFICE_SIGNING_KEY: emptyToUndefined(z.string().optional()),
    /** The key's id (`kid`), looked up by Klecx in BACKOFFICE_PUBLIC_KEYS. */
    BACKOFFICE_KEY_ID: emptyToUndefined(
      z
        .string()
        .regex(/^[\w.:-]{1,100}$/)
        .optional()
    ),
    /** Optional: Vercel's protection-bypass secret of the Klecx deployment, while its deployment protection is on. */
    KLECX_PROTECTION_BYPASS: emptyToUndefined(z.string().min(8).optional()),
    /** "true": talk to the in-process fake Klecx (tests, Playwright). Local only. */
    KLECX_FAKE: emptyToUndefined(
      z.enum(["true", "false"]).optional()
    ).transform((v) => v === "true"),
    // ── Scheduled jobs (Step 3.4). Vercel Cron sends `Authorization: Bearer
    // <CRON_SECRET>`; without it every /api/cron/* call is refused. ─────────
    CRON_SECRET: emptyToUndefined(z.string().min(16).optional()),
    // ── Cloudinary usage (Step 3.4, optional, all three or none): a separate
    // API key used only to read usage, never Klecx's upload credentials. ────
    CLOUDINARY_USAGE_CLOUD_NAME: emptyToUndefined(
      z
        .string()
        .regex(/^[A-Za-z0-9_-]{1,100}$/)
        .optional()
    ),
    CLOUDINARY_USAGE_API_KEY: emptyToUndefined(z.string().min(5).optional()),
    CLOUDINARY_USAGE_API_SECRET: emptyToUndefined(z.string().min(5).optional()),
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
          ctx.addIssue({
            code: "custom",
            path: [key],
            message: `is required when APP_ENV is ${env.APP_ENV}`,
          });
        }
      }
    }
    // Klecx's admin API (Step 2.2). The fake never runs on a deployment.
    if (env.KLECX_FAKE && env.APP_ENV !== "local") {
      ctx.addIssue({
        code: "custom",
        path: ["KLECX_FAKE"],
        message: `is refused when APP_ENV is ${env.APP_ENV} (the fake Klecx is for tests and local runs)`,
      });
    }
    // Each backoffice manages only its matching Klecx (guide A6).
    if (
      env.KLECX_AUDIENCE &&
      env.KLECX_AUDIENCE !== klecxAudienceFor(env.APP_ENV)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["KLECX_AUDIENCE"],
        message: `must be ${klecxAudienceFor(env.APP_ENV)} when APP_ENV is ${env.APP_ENV}`,
      });
    }
    if (!env.KLECX_FAKE) {
      const klecxKeys = [
        "KLECX_API_URL",
        "KLECX_AUDIENCE",
        "BACKOFFICE_SIGNING_KEY",
        "BACKOFFICE_KEY_ID",
      ] as const;
      if (klecxKeys.some((k) => env[k])) {
        for (const key of klecxKeys) {
          if (!env[key]) {
            ctx.addIssue({
              code: "custom",
              path: [key],
              message: `is required with the other Klecx variables (${klecxKeys.join(", ")})`,
            });
          }
        }
      }
      if (
        env.KLECX_API_URL &&
        env.APP_ENV !== "local" &&
        !env.KLECX_API_URL.startsWith("https://")
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["KLECX_API_URL"],
          message: `must start with https:// when APP_ENV is ${env.APP_ENV}`,
        });
      }
    }
    const cloudinaryKeys = [
      "CLOUDINARY_USAGE_CLOUD_NAME",
      "CLOUDINARY_USAGE_API_KEY",
      "CLOUDINARY_USAGE_API_SECRET",
    ] as const;
    if (cloudinaryKeys.some((k) => env[k])) {
      for (const key of cloudinaryKeys) {
        if (!env[key]) {
          ctx.addIssue({
            code: "custom",
            path: [key],
            message: `is required with the other Cloudinary usage variables (${cloudinaryKeys.join(", ")})`,
          });
        }
      }
    }
    if (env.BACKOFFICE_SIGNING_KEY) {
      // The message never repeats the value.
      const problem = signingKeyProblem(
        env.BACKOFFICE_SIGNING_KEY,
        env.BACKOFFICE_KEY_ID
      );
      if (problem)
        ctx.addIssue({
          code: "custom",
          path: ["BACKOFFICE_SIGNING_KEY"],
          message: problem,
        });
    }
  });

export type Env = z.infer<typeof envSchema>;

/** Parses `source` (process.env by default); throws a readable error naming every bad variable. */
export function parseEnv(
  source: Record<string, string | undefined> = process.env
): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const lines = result.error.issues.map(
      (i) => `  - ${i.path.join(".") || "(env)"}: ${i.message}`
    );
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
