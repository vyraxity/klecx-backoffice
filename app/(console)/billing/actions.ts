"use server";

import { runAdminAction } from "@/server/authz/actions";
import {
  runSubscriptionAction,
  type SubscriptionActionRequest,
} from "@/server/services/subscriptions";

/**
 * Step 5.1: the person's Billing tab and Billing → Disputes (cancel, change
 * plan, clear a dispute, record a refund approval). The service checks
 * `billing.manage`, the reason and every field; Klecx checks again.
 */
export async function subscriptionAction(req: SubscriptionActionRequest) {
  return runAdminAction((actor) => runSubscriptionAction(actor, req));
}
