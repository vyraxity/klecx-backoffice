"use server";

import { runAdminAction } from "@/server/authz/actions";
import {
  runDeletionAction,
  type DeletionActionRequest,
} from "@/server/services/deletions";

/**
 * Step 4.4: Restore and Erase now (People → Deletions), Re-run and Allow one
 * more (the person's Exports tab). The service checks the permission, step-up
 * (erase), the reason and the identity-check note; Klecx checks again.
 */
export async function deletionAction(req: DeletionActionRequest) {
  return runAdminAction((actor) => runDeletionAction(actor, req));
}
