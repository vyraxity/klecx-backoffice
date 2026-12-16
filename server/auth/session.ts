import "server-only";
import { headers as nextHeaders } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/server/db/client";
import { getEnv } from "@/server/env";
import { getAuth } from "@/server/auth/auth";
import { log } from "@/server/log";
import { isAllowedAdminEmail } from "@/lib/auth/email-domains";
import { SESSION_MAX_AGE_SECONDS } from "@/lib/auth/policy";
import { forgetRememberedDevices } from "@/server/auth/device-trust";

export type SignedInAdmin = {
  id: string;
  email: string;
  name: string;
  twoFactorEnabled: boolean;
  sessionId: string;
  /** When this session was created (the sign-in). */
  signedInAt: Date;
};

export type AdminSessionState =
  | { state: "signed_out"; reason?: "expired" | "disabled" }
  | { state: "needs_two_factor"; admin: SignedInAdmin }
  | { state: "ok"; admin: SignedInAdmin };

/**
 * Ends every session of an admin (disabled account, "sign out everywhere") and
 * forgets their remembered devices, so the next sign-in asks for the code again.
 */
export async function endAllSessions(adminId: string): Promise<number> {
  const { count } = await db.session.deleteMany({ where: { userId: adminId } });
  await forgetRememberedDevices(adminId);
  return count;
}

/**
 * Reads the caller's session and applies the staff rules that Better Auth
 * doesn't know about: the account must be ACTIVE and on an allowed domain
 * (otherwise every session of it is ended at once), and a session never
 * outlives 8 hours from its sign-in, however active.
 */
export async function getAdminSession(h?: Headers): Promise<AdminSessionState> {
  const requestHeaders = h ?? (await nextHeaders());
  const result = await getAuth().api.getSession({ headers: requestHeaders });
  if (!result) return { state: "signed_out" };

  const { session } = result;
  const admin = await db.admin.findUnique({
    where: { id: session.userId },
    select: { id: true, email: true, name: true, status: true, twoFactorEnabled: true },
  });
  if (
    !admin ||
    admin.status !== "ACTIVE" ||
    !isAllowedAdminEmail(admin.email, getEnv().ALLOWED_ADMIN_EMAIL_DOMAINS)
  ) {
    if (admin) {
      await endAllSessions(admin.id);
      log.warn({ adminId: admin.id, status: admin.status }, "admin_session_refused");
    }
    return { state: "signed_out", reason: "disabled" };
  }

  const signedInAt = new Date(session.createdAt);
  if (Date.now() - signedInAt.getTime() > SESSION_MAX_AGE_SECONDS * 1000) {
    await db.session.deleteMany({ where: { id: session.id } });
    return { state: "signed_out", reason: "expired" };
  }

  const signedIn: SignedInAdmin = {
    id: admin.id,
    email: admin.email,
    name: admin.name,
    twoFactorEnabled: admin.twoFactorEnabled,
    sessionId: session.id,
    signedInAt,
  };
  return admin.twoFactorEnabled ? { state: "ok", admin: signedIn } : { state: "needs_two_factor", admin: signedIn };
}

function signInUrl(reason?: "expired" | "disabled") {
  return reason ? `/sign-in?reason=${reason}` : "/sign-in";
}

/**
 * For every console page and server action (guide Step 1.2): signed in, active,
 * with two-factor on. Otherwise redirects: to `/sign-in`, or to
 * `/setup-two-factor` for an account that hasn't set it up yet (the only page
 * it can reach). `allowWithoutTwoFactor` is for that setup page alone.
 */
export async function requireAdmin(opts: { allowWithoutTwoFactor?: boolean } = {}): Promise<SignedInAdmin> {
  const s = await getAdminSession();
  if (s.state === "signed_out") redirect(signInUrl(s.reason));
  if (s.state === "needs_two_factor" && !opts.allowWithoutTwoFactor) redirect("/setup-two-factor");
  return s.admin;
}

export class AdminAuthError extends Error {
  constructor(
    readonly status: 401 | 403,
    readonly code: "signed_out" | "two_factor_required" | "forbidden"
  ) {
    super(code);
    this.name = "AdminAuthError";
  }
}

/** For the backoffice's own API routes: like `requireAdmin()`, but throws instead of redirecting. */
export async function requireAdminForApi(h: Headers): Promise<SignedInAdmin> {
  const s = await getAdminSession(h);
  if (s.state === "signed_out") throw new AdminAuthError(401, "signed_out");
  if (s.state === "needs_two_factor") throw new AdminAuthError(403, "two_factor_required");
  return s.admin;
}
