"use server";

import { runAdminAction } from "@/server/authz/actions";
import {
  disableAdmin,
  enableAdmin,
  endAdminSessions,
  inviteAdmin,
  reissueInvitation,
  resetAdminTwoFactor,
  sendAdminPasswordLink,
  revokeInvitation,
  setAdminRoles,
} from "@/server/services/admins";
import {
  answerOwnershipOffer,
  cancelOwnershipOffer,
  offerOwnership,
} from "@/server/services/ownership";

/**
 * Admins screen actions. Each service checks its permission (`admins.manage`,
 * or `ownership.transfer`), step-up and the Owner guards, and audits.
 */

export async function inviteAdminAction(input: {
  email: string;
  roleIds: string[];
  reason: string;
}) {
  return runAdminAction((actor) => inviteAdmin(actor, input));
}

export async function revokeInvitationAction(adminId: string, reason: string) {
  return runAdminAction((actor) => revokeInvitation(actor, adminId, reason));
}

export async function resendInvitationAction(adminId: string, reason: string) {
  return runAdminAction((actor) =>
    reissueInvitation(actor, adminId, "resend", reason)
  );
}

export async function renewInvitationAction(adminId: string, reason: string) {
  return runAdminAction((actor) =>
    reissueInvitation(actor, adminId, "renew", reason)
  );
}

export async function disableAdminAction(adminId: string, reason: string) {
  return runAdminAction((actor) => disableAdmin(actor, adminId, reason));
}

export async function enableAdminAction(adminId: string, reason: string) {
  return runAdminAction((actor) => enableAdmin(actor, adminId, reason));
}

export async function endAdminSessionsAction(adminId: string, reason: string) {
  return runAdminAction((actor) => endAdminSessions(actor, adminId, reason));
}

export async function resetAdminTwoFactorAction(
  adminId: string,
  reason: string
) {
  return runAdminAction((actor) => resetAdminTwoFactor(actor, adminId, reason));
}

export async function sendAdminPasswordLinkAction(
  adminId: string,
  reason: string
) {
  return runAdminAction((actor) =>
    sendAdminPasswordLink(actor, adminId, reason)
  );
}

export async function setAdminRolesAction(
  adminId: string,
  roleIds: string[],
  reason: string
) {
  return runAdminAction((actor) =>
    setAdminRoles(actor, adminId, { roleIds, reason })
  );
}

export async function offerOwnershipAction(toId: string, reason: string) {
  return runAdminAction(async (actor) => {
    await offerOwnership(actor, { toId, reason });
  });
}

export async function cancelOwnershipOfferAction(transferId: string) {
  return runAdminAction((actor) => cancelOwnershipOffer(actor, transferId));
}

export async function answerOwnershipOfferAction(
  transferId: string,
  accept: boolean
) {
  return runAdminAction((actor) =>
    answerOwnershipOffer(actor, { transferId, accept })
  );
}
