"use server";

import { runAdminAction } from "@/server/authz/actions";
import {
  runAccountAction,
  type AccountActionRequest,
} from "@/server/services/account-actions";

/**
 * Step 4.2: one action of the person page's Actions menu (or the Reserved
 * usernames page's Rename). The service checks the permission, step-up, the
 * reason and the action's own fields; Klecx checks the permission again.
 */
export async function accountAction(req: AccountActionRequest) {
  return runAdminAction((actor) => runAccountAction(actor, req));
}

