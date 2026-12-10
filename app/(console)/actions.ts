"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { signOut } from "@/server/auth/flows";
import { getAdminSession, requireAdmin } from "@/server/auth/session";
import { verifyStepUp } from "@/server/authz/step-up";
import { requestIdFrom } from "@/server/authz/permissions";
import { clientIp } from "@/server/rate-limit";

export async function signOutAction() {
  await signOut(await headers());
  redirect("/sign-in?reason=signed_out");
}

/**
 * Called by `<SessionKeepAlive>` while the admin is active on a page. Pages
 * rendered on the server can't renew the session cookie; a server action can,
 * so this is what pushes the 30-minute idle deadline back.
 */
export async function keepAliveAction(): Promise<{ signedIn: boolean }> {
  const s = await getAdminSession();
  return { signedIn: s.state === "ok" };
}

/**
 * Step-up: a fresh authenticator code, remembered on this session for 5
 * minutes (guide A3). The forms call it when an action answers `step_up_required`.
 */
export async function stepUpAction(
  code: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const admin = await requireAdmin();
  const h = await headers();
  const res = await verifyStepUp({
    adminId: admin.id,
    sessionId: admin.sessionId,
    code,
    requestId: requestIdFrom(h),
    ip: clientIp(h),
  });
  return res.ok ? { ok: true } : { ok: false, error: res.error };
}
