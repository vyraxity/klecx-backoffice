import "server-only";
import { db } from "@/server/db/client";
import { audit } from "@/server/audit";
import { sendEmail } from "@/server/email/send";
import { getEnv } from "@/server/env";
import {
  auditRefusal,
  authorize,
  getAdminAccess,
  hasFreshStepUp,
  Refused,
  type Actor,
} from "@/server/authz/permissions";
import { ADMIN_ROLE_KEY, OWNER_ROLE_KEY } from "@/lib/permissions/catalog";

/**
 * Ownership transfer (guide A3). The Owner role is never assigned: the Owner
 * offers it to an active staff member holding the Admin role (step-up), who
 * accepts within 48 hours (their own step-up). Then, in one transaction, the
 * recipient becomes the Owner and the previous Owner becomes an Admin. Only
 * one offer is open at a time; the Owner can cancel it, the recipient decline it.
 */

export const OWNERSHIP_TRANSFER_TTL_HOURS = 48;

export async function expireOwnershipTransfers(now = new Date()) {
  await db.ownershipTransfer.updateMany({
    where: { status: "PENDING", expiresAt: { lte: now } },
    data: { status: "EXPIRED", decidedAt: now },
  });
}

export async function pendingOwnershipTransfer() {
  await expireOwnershipTransfers();
  return db.ownershipTransfer.findFirst({
    where: { status: "PENDING" },
    include: {
      from: { select: { id: true, name: true, email: true } },
      to: { select: { id: true, name: true, email: true } },
    },
  });
}

function auditRow(
  actor: Actor,
  action: string,
  transferId: string,
  metadata: Record<string, unknown>,
  reason?: string
) {
  return {
    adminId: actor.id,
    action,
    permission:
      action === "ownership.transfer_offered" ||
      action === "ownership.transfer_canceled"
        ? "ownership.transfer"
        : null,
    targetType: "ownership_transfer",
    targetId: transferId,
    reason: reason ?? null,
    metadata,
    result: "ok" as const,
    requestId: actor.requestId,
    ip: actor.ip,
  };
}

export async function offerOwnership(
  actor: Actor,
  input: { toId: string; reason: string }
): Promise<{ id: string }> {
  await authorize(actor, "ownership.transfer", {
    action: "ownership.transfer_offered",
    stepUp: true,
    targetType: "admin",
    targetId: input.toId,
  });
  // The permission is built into the Owner role only, but check the role too.
  if (!actor.access.isOwner)
    throw new Refused("forbidden", "Only the Owner can transfer ownership.");
  const reason = input.reason.trim();
  if (!reason) throw new Refused("invalid", "Give a reason.");
  if (input.toId === actor.id)
    throw new Refused("not_on_self", "You're already the Owner.");

  const to = await db.admin.findUnique({
    where: { id: input.toId },
    select: { id: true, status: true, email: true },
  });
  const toAccess = to ? await getAdminAccess(to.id) : null;
  if (!to || to.status !== "ACTIVE" || !toAccess?.isAdminRole) {
    await auditRefusal(
      actor,
      "ownership.transfer_offered",
      "ownership.transfer",
      "invalid",
      {
        targetType: "admin",
        targetId: input.toId,
      }
    );
    throw new Refused(
      "invalid",
      "Ownership can only go to an active staff member with the Admin role."
    );
  }

  await expireOwnershipTransfers();
  const now = new Date();
  const created = await db.$transaction(async (tx) => {
    // One open offer at a time: a new one replaces the old.
    await tx.ownershipTransfer.updateMany({
      where: { status: "PENDING" },
      data: { status: "CANCELED", decidedAt: now },
    });
    const row = await tx.ownershipTransfer.create({
      data: {
        fromId: actor.id,
        toId: to.id,
        expiresAt: new Date(
          now.getTime() + OWNERSHIP_TRANSFER_TTL_HOURS * 60 * 60 * 1000
        ),
      },
      select: { id: true, expiresAt: true },
    });
    await audit(
      auditRow(
        actor,
        "ownership.transfer_offered",
        row.id,
        { toId: to.id },
        reason
      ),
      tx
    );
    return row;
  });

  const env = getEnv();
  await sendEmail({
    to: to.email,
    subject: "You're offered ownership of Klecx Backoffice",
    text: [
      `The Owner of Klecx Backoffice (${env.APP_ENV}) offered to make you the Owner.`,
      "",
      "As Owner you can do everything, including transferring ownership again; the current Owner becomes an Admin.",
      `Accept or decline it on the Admins page before ${created.expiresAt.toUTCString()}. Accepting asks for a code from your authenticator app.`,
      "",
      new URL("/admins", env.APP_URL).toString(),
    ].join("\n"),
  });
  return { id: created.id };
}

export async function cancelOwnershipOffer(
  actor: Actor,
  transferId: string
): Promise<void> {
  await authorize(actor, "ownership.transfer", {
    action: "ownership.transfer_canceled",
    targetType: "ownership_transfer",
    targetId: transferId,
  });
  await db.$transaction(async (tx) => {
    const updated = await tx.ownershipTransfer.updateMany({
      where: { id: transferId, fromId: actor.id, status: "PENDING" },
      data: { status: "CANCELED", decidedAt: new Date() },
    });
    if (updated.count !== 1)
      throw new Refused("conflict", "There's no open offer to cancel.");
    await audit(
      auditRow(actor, "ownership.transfer_canceled", transferId, {}),
      tx
    );
  });
}

/**
 * The recipient's answer. Accepting needs their own step-up (not a
 * permission: the offer itself is what lets them take it).
 */
export async function answerOwnershipOffer(
  actor: Actor,
  input: { transferId: string; accept: boolean }
): Promise<void> {
  const action = input.accept
    ? "ownership.transfer_accepted"
    : "ownership.transfer_declined";
  await expireOwnershipTransfers();
  const transfer = await db.ownershipTransfer.findUnique({
    where: { id: input.transferId },
  });
  if (!transfer || transfer.toId !== actor.id)
    throw new Refused("not_found", "There's no offer for you.");
  if (transfer.status !== "PENDING")
    throw new Refused("conflict", "This offer is no longer open.");

  if (!input.accept) {
    await db.$transaction(async (tx) => {
      await tx.ownershipTransfer.update({
        where: { id: transfer.id },
        data: { status: "DECLINED", decidedAt: new Date() },
      });
      await audit(
        auditRow(actor, action, transfer.id, { fromId: transfer.fromId }),
        tx
      );
    });
    return;
  }

  if (!(await hasFreshStepUp(actor.sessionId))) {
    throw new Refused(
      "step_up_required",
      "Enter a code from your authenticator app to continue."
    );
  }
  if (!actor.access.isAdminRole) {
    await auditRefusal(actor, action, null, "invalid", {
      targetType: "ownership_transfer",
      targetId: transfer.id,
    });
    throw new Refused(
      "invalid",
      "Only a staff member with the Admin role can become the Owner."
    );
  }

  const now = new Date();
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('backoffice:owner'))`;
    const claimed = await tx.ownershipTransfer.updateMany({
      where: { id: transfer.id, status: "PENDING", expiresAt: { gt: now } },
      data: { status: "ACCEPTED", decidedAt: now },
    });
    if (claimed.count !== 1)
      throw new Refused("conflict", "This offer is no longer open.");
    const from = await tx.admin.findUnique({
      where: { id: transfer.fromId },
      select: { status: true },
    });
    const fromStillOwner = await tx.adminRole.findUnique({
      where: {
        adminId_roleId: { adminId: transfer.fromId, roleId: OWNER_ROLE_KEY },
      },
    });
    if (!from || from.status !== "ACTIVE" || !fromStillOwner) {
      throw new Refused(
        "conflict",
        "The person who made this offer is no longer the Owner."
      );
    }
    await tx.adminRole.delete({
      where: {
        adminId_roleId: { adminId: transfer.fromId, roleId: OWNER_ROLE_KEY },
      },
    });
    await tx.adminRole.upsert({
      where: {
        adminId_roleId: { adminId: transfer.fromId, roleId: ADMIN_ROLE_KEY },
      },
      create: {
        adminId: transfer.fromId,
        roleId: ADMIN_ROLE_KEY,
        grantedById: actor.id,
      },
      update: {},
    });
    await tx.adminRole.create({
      data: {
        adminId: actor.id,
        roleId: OWNER_ROLE_KEY,
        grantedById: transfer.fromId,
      },
    });
    // The Owner holds every permission: the Admin role would only be noise.
    await tx.adminRole.deleteMany({
      where: { adminId: actor.id, roleId: ADMIN_ROLE_KEY },
    });
    await audit(
      auditRow(actor, action, transfer.id, {
        fromId: transfer.fromId,
        toId: actor.id,
      }),
      tx
    );
  });
}
