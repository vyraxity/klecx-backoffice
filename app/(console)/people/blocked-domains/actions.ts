"use server";

import { runAdminAction } from "@/server/authz/actions";
import {
  addBlockedDomain,
  removeBlockedDomain,
  type AddBlockedDomainRequest,
  type RemoveBlockedDomainRequest,
} from "@/server/services/blocked-domains";

/**
 * Step 4.7: People → Blocked domains (`signups.manage`).
 * The service checks `signups.manage`, validates domain and reason, and calls
 * Klecx through `klecxFor(actor)` with an idempotency key and audit logging.
 */
export async function addBlockedDomainAction(req: AddBlockedDomainRequest) {
  return runAdminAction((actor) => addBlockedDomain(actor, req));
}

export async function removeBlockedDomainAction(
  req: RemoveBlockedDomainRequest
) {
  return runAdminAction((actor) => removeBlockedDomain(actor, req));
}
