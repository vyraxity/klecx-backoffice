import "server-only";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { twoFactor } from "better-auth/plugins";
import { db } from "@/server/db/client";
import { getEnv } from "@/server/env";
import { isAllowedAdminEmail } from "@/lib/auth/email-domains";
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  REMEMBER_DEVICE_SECONDS,
  SESSION_IDLE_SECONDS,
  SESSION_REFRESH_SECONDS,
} from "@/lib/auth/policy";
import { onAdminSignedIn } from "@/server/auth/sign-in-alert";
import { log } from "@/server/log";

/** Password sign-in paths the twoFactor plugin challenges. */
const TWO_FACTOR_CHALLENGED_PATHS = new Set(["/sign-in/email"]);

/**
 * Better Auth for staff (guide A3, Step 1.2):
 * - email + password only, **sign-up disabled** (accounts come from invitations,
 *   `server/services/invitations.ts`), no social sign-in;
 * - two-factor (TOTP) is mandatory: `requireAdmin()` sends an account without
 *   it to `/setup-two-factor`; "Remember this device" skips the code on one device
 *   for 7 days from when it was entered (`server/auth/device-trust.ts`);
 * - sessions last 30 minutes without activity (pushed back every 5 minutes of
 *   use) and at most 8 hours (`requireAdmin()` checks the sign-in time);
 * - cookies are prefixed `klecx-backoffice` so they never mix with Klecx's
 *   cookies on `localhost` (cookies ignore the port).
 *
 * Only a few endpoints are reachable from the browser (`app/api/auth/[...all]`):
 * the rest are used from the server through `auth.api`.
 */
function createAuth() {
  const env = getEnv();
  return betterAuth({
    appName: "Klecx Backoffice",
    baseURL: env.APP_URL,
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [env.APP_URL],
    // Better Auth's own messages go through our logger; their extra arguments
    // (which can hold emails or request data) are dropped.
    logger: {
      level: "warn",
      log: (level, message) => {
        const line = { source: "better-auth" };
        if (level === "error") log.error(line, message);
        else if (level === "warn") log.warn(line, message);
        else log.info(line, message);
      },
    },
    database: prismaAdapter(db, { provider: "postgresql" }),
    user: {
      modelName: "admin",
      additionalFields: {
        status: { type: "string", required: false, input: false },
      },
    },
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: PASSWORD_MIN_LENGTH,
      maxPasswordLength: PASSWORD_MAX_LENGTH,
    },
    session: {
      expiresIn: SESSION_IDLE_SECONDS,
      updateAge: SESSION_REFRESH_SECONDS,
      cookieCache: { enabled: false },
    },
    advanced: {
      cookiePrefix: "klecx-backoffice",
      useSecureCookies: env.APP_ENV !== "local",
      ipAddress: {
        // Set by Vercel's edge (not the browser) on deployed environments.
        ipAddressHeaders: env.APP_ENV === "local" ? [] : ["x-real-ip", "x-forwarded-for"],
      },
    },
    databaseHooks: {
      session: {
        create: {
          before: async (session) => {
            const admin = await db.admin.findUnique({
              where: { id: session.userId },
              select: { status: true, email: true },
            });
            // Disabled or not-yet-accepted accounts, and addresses outside the
            // allowed domains, never get a session. Same answer as a wrong password.
            if (
              !admin ||
              admin.status !== "ACTIVE" ||
              !isAllowedAdminEmail(admin.email, getEnv().ALLOWED_ADMIN_EMAIL_DOMAINS)
            ) {
              throw new APIError("UNAUTHORIZED", {
                message: "Invalid email or password",
                code: "INVALID_EMAIL_OR_PASSWORD",
              });
            }
          },
          after: async (session, ctx) => {
            // Alert only for full sign-ins: an account without two-factor can
            // reach nothing but the setup page, and with two-factor on, a correct
            // password only creates a temporary session that the plugin swaps for
            // the real one once the code is entered.
            const admin = await db.admin.findUnique({
              where: { id: session.userId },
              select: { twoFactorEnabled: true },
            });
            if (!admin?.twoFactorEnabled) return;
            if (ctx?.path && TWO_FACTOR_CHALLENGED_PATHS.has(ctx.path)) return;
            await onAdminSignedIn(session);
          },
        },
      },
    },
    plugins: [
      twoFactor({
        issuer: "Klecx Backoffice",
        // The pending-challenge cookie lasts 5 minutes.
        twoFactorCookieMaxAge: 5 * 60,
        // "Remember this device": Better Auth renews its row at each use; the fixed
        // 7 days from the code are enforced by `server/auth/device-trust.ts`.
        trustDeviceMaxAge: REMEMBER_DEVICE_SECONDS,
      }),
      // Last: sets cookies from server actions (`auth.api.*` with headers).
      nextCookies(),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;

const g = globalThis as unknown as { __backofficeAuth?: Auth };

/** Created on first use, so importing this module never needs the environment. */
export function getAuth(): Auth {
  g.__backofficeAuth ??= createAuth();
  return g.__backofficeAuth;
}
