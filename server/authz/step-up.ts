import "server-only";
import { base32 } from "@better-auth/utils/base32";
import { createOTP } from "@better-auth/utils/otp";
import { symmetricDecrypt } from "better-auth/crypto";
import { db } from "@/server/db/client";
import { getAuth } from "@/server/auth/auth";
import { audit } from "@/server/audit";
import { consume } from "@/server/rate-limit";
import { errInfo, log } from "@/server/log";
import { normalizeTotpCode, TOTP_CODE_PATTERN } from "@/lib/auth/two-factor";

/**
 * Step-up (guide A3): before a high-impact action, the staff member enters a
 * fresh code from their authenticator app. A correct code is remembered on the
 * session (`sessions.step_up_at`) for 5 minutes (`STEP_UP_WINDOW_SECONDS`).
 *
 * Only the authenticator code counts here, not a backup code: backup codes are
 * for a lost phone at sign-in. The code is checked against the secret Better
 * Auth's two-factor plugin stored (encrypted with the auth secret), the same
 * way the plugin checks it, without going through its endpoints (which aren't
 * exposed). Five tries per 10 minutes per admin.
 */

export type StepUpResult =
  | { ok: true }
  | {
      ok: false;
      error: "invalid_code" | "rate_limited" | "two_factor_missing";
    };

/** Same format as Better Auth's generated secrets, or `base32:<secret>` for imported ones. */
async function decryptSecret(data: string) {
  const ctx = await getAuth().$context;
  const secret = await symmetricDecrypt({ key: ctx.secretConfig, data });
  if (!secret.startsWith("base32:")) return secret;
  return base32.decode(secret.slice(7).toUpperCase());
}

export async function verifyStepUp(input: {
  adminId: string;
  sessionId: string;
  code: string;
  requestId?: string;
  ip?: string | null;
}): Promise<StepUpResult> {
  const limited = await consume("stepup:admin", input.adminId);
  if (!limited.ok) return { ok: false, error: "rate_limited" };

  const code = normalizeTotpCode(input.code);
  if (!TOTP_CODE_PATTERN.test(code))
    return { ok: false, error: "invalid_code" };

  const row = await db.twoFactor.findFirst({
    where: { userId: input.adminId, verified: true },
    select: { secret: true },
  });
  if (!row) return { ok: false, error: "two_factor_missing" };

  let valid = false;
  try {
    valid = await createOTP(await decryptSecret(row.secret)).verify(code);
  } catch (err) {
    log.error({ err: errInfo(err) }, "step_up_check_failed");
  }
  if (!valid) {
    await audit({
      adminId: input.adminId,
      action: "step_up.failed",
      result: "refused",
      requestId: input.requestId,
      ip: input.ip,
    });
    return { ok: false, error: "invalid_code" };
  }

  await db.session.updateMany({
    where: { id: input.sessionId, userId: input.adminId },
    data: { stepUpAt: new Date() },
  });
  return { ok: true };
}
