"use server";

import { runAdminAction } from "@/server/authz/actions";
import {
  runSubscriptionAction,
  type SubscriptionActionRequest,
} from "@/server/services/subscriptions";
import { rerunBillingEvent, type RerunRequest } from "@/server/services/billing-events";

/**
 * Step 5.1: the person's Billing tab and Billing → Disputes (cancel, change
 * plan, clear a dispute, record a refund approval). The service checks
 * `billing.manage`, the reason and every field; Klecx checks again.
 */
export async function subscriptionAction(req: SubscriptionActionRequest) {
  return runAdminAction((actor) => runSubscriptionAction(actor, req));
}

/** Step 5.3: re-run a stored billing event (Events inbox, event page, Billing tab). */
export async function billingEventAction(req: RerunRequest) {
  return runAdminAction((actor) => rerunBillingEvent(actor, req));
}
