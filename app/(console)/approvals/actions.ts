"use server";

import { runAdminAction } from "@/server/authz/actions";
import { decideApproval } from "@/server/services/approvals";

/** Approvals screen: approve or refuse (`approvals.decide` + step-up, never one's own request). */
export async function decideApprovalAction(
  approvalId: string,
  decision: "approve" | "refuse",
  note: string
) {
  return runAdminAction((actor) =>
    decideApproval(actor, { approvalId, decision, note })
  );
}
