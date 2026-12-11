"use server";

import { runAdminAction } from "@/server/authz/actions";
import { endOwnSessions } from "@/server/services/account";

export async function signOutEverywhereAction(reason: string) {
  return runAdminAction((actor) => endOwnSessions(actor, reason));
}
