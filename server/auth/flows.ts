import "server-only";
import { APIError } from "better-auth/api";
import { getAuth } from "@/server/auth/auth";
import { clientIp, consume } from "@/server/rate-limit";
import { errInfo, log } from "@/server/log";
import { normalizeEmail } from "@/lib/auth/email-domains";
import { manualEntryKey, normalizeTotpCode, TOTP_CODE_PATTERN } from "@/lib/auth/two-factor";
import { db } from "@/server/db/client";
import { onAdminSignedIn } from "@/server/auth/sign-in-alert";
import {
  rememberedDeviceCookie,
  rememberedUntil,
  serializeCookie,
  withoutTrustDeviceCookie,
  type RememberedDeviceCookie,
} from "@/server/auth/device-trust";

/**
 * The sign-in and two-factor steps, called by the server actions in
 * `app/(auth)/actions.ts`. Better Auth's HTTP endpoints aren't exposed at all
 * (no `app/api/auth` route): everything goes through `auth.api` on the server,
 * where the rate limits apply. `nextCookies()` sets the cookies of a server
 * action; `setCookie` is returned for tests, which run outside Next.js.
 */

export type FlowError =
  | "invalid_credentials"
  | "rate_limited"
  | "invalid_code"
  | "challenge_expired"
  | "invalid_password"
  | "already_enabled";

export type FlowFailure = { ok: false; error: FlowError; retryAfterSeconds?: number };

export type FlowResult<T = object> = ({ ok: true; setCookie: string | null } & T) | FlowFailure;

function errorCode(err: unknown): string | undefined {
  if (err instanceof APIError) return (err.body as { code?: string } | undefined)?.code;
  return undefined;
}

async function limited(...checks: Parameters<typeof consume>[]): Promise<FlowFailure | null> {
  for (const [name, key] of checks) {
    const r = await consume(name, key);
    if (!r.ok) {
      log.warn({ limit: name }, "rate_limited");
      return { ok: false, error: "rate_limited", retryAfterSeconds: r.retryAfterSeconds };
    }
  }
  return null;
}

/**
 * Step 1: email + password. Next: the two-factor code, (no two-factor yet) its setup,
 * or, on a device remembered within the last 7 days, straight in (`signed_in`).
 */
export async function signInWithPassword(
  emailInput: string,
  password: string,
  headers: Headers
): Promise<FlowResult<{ next: "two_factor" | "setup_two_factor" | "signed_in" }>> {
  const email = normalizeEmail(emailInput);
  const refused = await limited(["signin:ip", clientIp(headers)], ["signin:email", email]);
  if (refused) return refused;
  if (!email || !password) return { ok: false, error: "invalid_credentials" };
  try {
    // Better Auth skips the code when its trusted-device cookie is valid; it renews
    // that trust at every use, so it only sees the cookie while our fixed 7-day
    // window (set when the code was entered) still runs for this admin.
    const admin = await db.admin.findUnique({ where: { email }, select: { id: true } });
    const remembered = admin ? rememberedUntil(headers, admin.id) : null;
    const { headers: out, response } = await getAuth().api.signInEmail({
      body: { email, password },
      headers: remembered ? headers : withoutTrustDeviceCookie(headers),
      returnHeaders: true,
    });
    const res = response as { twoFactorRedirect?: boolean; token?: string; user?: { twoFactorEnabled?: boolean | null } };
    if (res.twoFactorRedirect) return { ok: true, next: "two_factor", setCookie: out.get("set-cookie") };
    if (remembered && res.user?.twoFactorEnabled && res.token) {
      // A full sign-in without the code: the alert the code step would have sent.
      const session = await db.session.findUnique({
        where: { token: res.token },
        select: { userId: true, ipAddress: true, userAgent: true },
      });
      if (session) await onAdminSignedIn(session);
      log.info({ adminId: session?.userId }, "admin_signed_in_remembered_device");
      return { ok: true, next: "signed_in", setCookie: out.get("set-cookie") };
    }
    return { ok: true, next: "setup_two_factor", setCookie: out.get("set-cookie") };
  } catch (err) {
    if (!(err instanceof APIError)) log.error({ err: errInfo(err) }, "sign_in_failed");
    return { ok: false, error: "invalid_credentials" };
  }
}

/**
 * Step 2: the authenticator code, or a backup code. Needs the pending-challenge cookie.
 * With `rememberDevice`, the next sign-ins on this device skip the code for 7 days:
 * the caller sets `rememberCookie` (it is also in `setCookie`, for tests).
 */
export async function verifySignInCode(
  kind: "totp" | "backup",
  codeInput: string,
  headers: Headers,
  options: { rememberDevice?: boolean } = {}
): Promise<FlowResult<{ rememberCookie: RememberedDeviceCookie | null }>> {
  const refused = await limited(["2fa:ip", clientIp(headers)]);
  if (refused) return refused;
  const code = kind === "totp" ? normalizeTotpCode(codeInput) : codeInput.trim();
  if (!code || (kind === "totp" && !TOTP_CODE_PATTERN.test(code)) || code.length > 64) {
    return { ok: false, error: "invalid_code" };
  }
  const trustDevice = options.rememberDevice === true;
  try {
    const auth = getAuth();
    const { headers: out, response } =
      kind === "totp"
        ? await auth.api.verifyTOTP({ body: { code, trustDevice }, headers, returnHeaders: true })
        : await auth.api.verifyBackupCode({ body: { code, trustDevice }, headers, returnHeaders: true });
    const adminId = (response as { user?: { id?: string } }).user?.id;
    const rememberCookie = trustDevice && adminId ? rememberedDeviceCookie(adminId) : null;
    if (rememberCookie) log.info({ adminId }, "admin_device_remembered");
    const setCookie = [out.get("set-cookie"), rememberCookie && serializeCookie(rememberCookie)]
      .filter(Boolean)
      .join(", ");
    return { ok: true, setCookie: setCookie || null, rememberCookie };
  } catch (err) {
    const code = errorCode(err);
    if (code === "INVALID_TWO_FACTOR_COOKIE" || code === "TWO_FACTOR_NOT_ENABLED") {
      return { ok: false, error: "challenge_expired" };
    }
    if (!(err instanceof APIError)) log.error({ err: errInfo(err) }, "two_factor_verify_failed");
    return { ok: false, error: "invalid_code" };
  }
}

/**
 * Two-factor setup, part 1: checks the password and creates a new secret and
 * backup codes. Nothing changes for sign-in until part 2 confirms a code.
 */
export async function startTwoFactorSetup(
  password: string,
  headers: Headers
): Promise<FlowResult<{ totpUri: string; manualKey: string; backupCodes: string[] }>> {
  try {
    const res = (await getAuth().api.enableTwoFactor({ body: { password }, headers })) as {
      totpURI?: string;
      backupCodes?: string[];
    };
    const totpUri = res.totpURI ?? "";
    return {
      ok: true,
      setCookie: null,
      totpUri,
      manualKey: manualEntryKey(totpUri),
      backupCodes: res.backupCodes ?? [],
    };
  } catch (err) {
    const code = errorCode(err);
    if (code === "INVALID_PASSWORD") return { ok: false, error: "invalid_password" };
    if (code === "TOTP_ALREADY_ENABLED" || code === "TWO_FACTOR_ALREADY_ENABLED") {
      return { ok: false, error: "already_enabled" };
    }
    if (!(err instanceof APIError)) log.error({ err: errInfo(err) }, "two_factor_setup_failed");
    return { ok: false, error: "invalid_password" };
  }
}

/** Part 2: the first code from the app turns two-factor on (Better Auth renews the session). */
export async function confirmTwoFactorSetup(codeInput: string, headers: Headers): Promise<FlowResult> {
  const refused = await limited(["2fa:ip", clientIp(headers)]);
  if (refused) return refused;
  const code = normalizeTotpCode(codeInput);
  if (!TOTP_CODE_PATTERN.test(code)) return { ok: false, error: "invalid_code" };
  try {
    const { headers: out } = await getAuth().api.verifyTOTP({
      body: { code },
      headers,
      returnHeaders: true,
    });
    return { ok: true, setCookie: out.get("set-cookie") };
  } catch (err) {
    if (!(err instanceof APIError)) log.error({ err: errInfo(err) }, "two_factor_confirm_failed");
    return { ok: false, error: "invalid_code" };
  }
}

export async function signOut(headers: Headers): Promise<void> {
  try {
    await getAuth().api.signOut({ headers });
  } catch {
    // Already signed out.
  }
}
