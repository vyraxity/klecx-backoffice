"use server";

import { runAdminAction } from "@/server/authz/actions";
import { runBillingDriftAction, type BillingDriftActionRequest } from "@/server/services/billing-drifts";

/**
 * Step 5.5: Billing → Drift (re-sync from Creem, dismiss). The service checks
 * `billing.manage`, the reason and the ids; Klecx checks again.
 */
export async function billingDriftAction(req: BillingDriftActionRequest) {
  return runAdminAction((actor) => runBillingDriftAction(actor, req));
}
