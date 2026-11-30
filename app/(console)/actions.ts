"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { signOut } from "@/server/auth/flows";
import { getAdminSession } from "@/server/auth/session";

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
