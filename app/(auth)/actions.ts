"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  confirmTwoFactorSetup,
  signInWithPassword,
  startTwoFactorSetup,
  verifySignInCode,
} from "@/server/auth/flows";
import { requireAdmin } from "@/server/auth/session";
import { acceptInvitation, InvitationRefused } from "@/server/services/invitations";
import { setPasswordWithLink } from "@/server/services/password-links";
import { clientIp, consume } from "@/server/rate-limit";
import { errInfo, log } from "@/server/log";

/**
 * Server actions of the sign-in pages. Next.js refuses a server action posted
 * from another origin, and `nextCookies()` sets Better Auth's cookies here.
 * Business rules live in `server/auth/flows.ts` and `server/services/invitations.ts`.
 */

/** An error code, and what the person typed (never passwords) so the form can keep it. */
export type FormState = { error?: string; values?: { email?: string; name?: string } } | undefined;

const str = (v: FormDataEntryValue | null) => (typeof v === "string" ? v : "");

export async function signInAction(_prev: FormState, form: FormData): Promise<FormState> {
  const email = str(form.get("email"));
  const res = await signInWithPassword(email, str(form.get("password")), await headers());
  if (!res.ok) return { error: res.error, values: { email } };
  redirect(res.next === "two_factor" ? "/two-factor" : res.next === "signed_in" ? "/" : "/setup-two-factor");
}

export async function verifyCodeAction(_prev: FormState, form: FormData): Promise<FormState> {
  const kind = str(form.get("kind")) === "backup" ? "backup" : "totp";
  const rememberDevice = str(form.get("rememberDevice")) === "on";
  const res = await verifySignInCode(kind, str(form.get("code")), await headers(), { rememberDevice });
  if (!res.ok) return { error: res.error };
  // Better Auth's own cookies are set by `nextCookies()`; this one is ours (the fixed 7 days).
  if (res.rememberCookie) {
    (await cookies()).set(res.rememberCookie.name, res.rememberCookie.value, res.rememberCookie.options);
  }
  redirect("/");
}

export type SetupStart =
  | { ok: true; totpUri: string; manualKey: string; backupCodes: string[] }
  | { ok: false; error: string };

export async function startSetupAction(password: string): Promise<SetupStart> {
  const admin = await requireAdmin({ allowWithoutTwoFactor: true });
  if (admin.twoFactorEnabled) return { ok: false, error: "already_enabled" };
  const res = await startTwoFactorSetup(password, await headers());
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true, totpUri: res.totpUri, manualKey: res.manualKey, backupCodes: res.backupCodes };
}

/**
 * Turning two-factor on replaces the session (new cookie), so the setup page
 * can't simply re-render: this redirects to the console on success. That's why
 * the backup codes are shown before this step, not after.
 */
export async function confirmSetupAction(code: string): Promise<{ ok: false; error: string }> {
  const admin = await requireAdmin({ allowWithoutTwoFactor: true });
  if (admin.twoFactorEnabled) return { ok: false, error: "already_enabled" };
  const res = await confirmTwoFactorSetup(code, await headers());
  if (!res.ok) return { ok: false, error: res.error };
  redirect("/");
}

export async function acceptInvitationAction(token: string, _prev: FormState, form: FormData): Promise<FormState> {
  const h = await headers();
  const name = str(form.get("name"));
  const values = { name };
  const limited = await consume("invitation:ip", clientIp(h));
  if (!limited.ok) return { error: "rate_limited", values };

  const password = str(form.get("password"));
  if (password !== str(form.get("confirmPassword"))) return { error: "passwords_differ", values };

  let email: string;
  try {
    ({ email } = await acceptInvitation({ token, name, password }));
  } catch (err) {
    if (err instanceof InvitationRefused) return { error: err.code, values };
    log.error({ err: errInfo(err) }, "invitation_accept_failed");
    return { error: "unexpected", values };
  }

  // Straight on to two-factor setup, which needs a (password-only) session.
  const signedIn = await signInWithPassword(email, password, h);
  redirect(signedIn.ok ? "/setup-two-factor" : "/sign-in");
}

export async function setPasswordAction(token: string, _prev: FormState, form: FormData): Promise<FormState> {
  const limited = await consume("password_link:ip", clientIp(await headers()));
  if (!limited.ok) return { error: "rate_limited" };
  const password = str(form.get("password"));
  if (password !== str(form.get("confirmPassword"))) return { error: "passwords_differ" };
  try {
    await setPasswordWithLink({ token, password });
  } catch (err) {
    if (err instanceof InvitationRefused) return { error: err.code };
    log.error({ err: errInfo(err) }, "password_link_failed");
    return { error: "unexpected" };
  }
  // Two-factor stays: they sign in with the new password and their code.
  redirect("/sign-in?reason=password_changed");
}
