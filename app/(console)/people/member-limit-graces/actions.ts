"use server";

import { runAdminAction } from "@/server/authz/actions";
import {
  runMemberLimitGraceAction,
  type MemberLimitGraceActionRequest,
} from "@/server/services/member-limit-graces";

/**
 * Step 4.6: Extend and Restore actions for People → Over collaborator limit.
 * The service checks `collaborators.manage`, the days range (1–30) and the
 * reason; Klecx checks again and audits in its own log.
 */
export async function memberLimitGraceAction(req: MemberLimitGraceActionRequest) {
  return runAdminAction((actor) => runMemberLimitGraceAction(actor, req));
}
