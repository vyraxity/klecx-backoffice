"use server";

import { runAdminAction } from "@/server/authz/actions";
import {
  adjustCredits,
  runApprovedAdjustment,
  type AdjustRequest,
} from "@/server/services/credits";

/**
 * Step 5.2: Adjust credits (the person's Credits tab) and Run an approved
 * adjustment (Credits tab and Approvals). The service checks the permission,
 * the role limits (four eyes, guide A3) and the reason; Klecx checks again.
 */
export async function adjustCreditsAction(req: AdjustRequest) {
  return runAdminAction((actor) => adjustCredits(actor, req));
}

export async function runApprovedAdjustmentAction(approvalId: string) {
  return runAdminAction((actor) => runApprovedAdjustment(actor, approvalId));
}
