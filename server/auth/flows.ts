import "server-only";
import { APIError } from "better-auth/api";
import { getAuth } from "@/server/auth/auth";
import { clientIp, consume } from "@/server/rate-limit";
import { errInfo, log } from "@/server/log";
import { normalizeEmail } from "@/lib/auth/email-domains";
import { manualEntryKey, normalizeTotpCode, TOTP_CODE_PATTERN } from "@/lib/auth/two-factor";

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

/** Step 1: email + password. Next: the two-factor code, or (no two-factor yet) its setup. */
export async function signInWithPassword(
  emailInput: string,
  password: string,
  headers: Headers
): Promise<FlowResult<{ next: "two_factor" | "setup_two_factor" }>> {
  const email = normalizeEmail(emailInput);
  const refused = await limited(["signin:ip", clientIp(headers)], ["signin:email", email]);
  if (refused) return refused;
  if (!email || !password) return { ok: false, error: "invalid_credentials" };
  try {
    const { headers: out, response } = await getAuth().api.signInEmail({
      body: { email, password },
      headers,
      returnHeaders: true,
    });
    const next = (response as { twoFactorRedirect?: boolean }).twoFactorRedirect
      ? "two_factor"
      : "setup_two_factor";
    return { ok: true, next, setCookie: out.get("set-cookie") };
  } catch (err) {
    if (!(err instanceof APIError)) log.error({ err: errInfo(err) }, "sign_in_failed");
    return { ok: false, error: "invalid_credentials" };
  }
}

/** Step 2: the authenticator code, or a backup code. Needs the pending-challenge cookie. */
export async function verifySignInCode(
  kind: "totp" | "backup",
  codeInput: string,
  headers: Headers
): Promise<FlowResult> {
  const refused = await limited(["2fa:ip", clientIp(headers)]);
  if (refused) return refused;
  const code = kind === "totp" ? normalizeTotpCode(codeInput) : codeInput.trim();
  if (!code || (kind === "totp" && !TOTP_CODE_PATTERN.test(code)) || code.length > 64) {
    return { ok: false, error: "invalid_code" };
  }
  try {
    const auth = getAuth();
    const { headers: out } =
      kind === "totp"
        ? await auth.api.verifyTOTP({ body: { code, trustDevice: false }, headers, returnHeaders: true })
        : await auth.api.verifyBackupCode({ body: { code, trustDevice: false }, headers, returnHeaders: true });
    return { ok: true, setCookie: out.get("set-cookie") };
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
