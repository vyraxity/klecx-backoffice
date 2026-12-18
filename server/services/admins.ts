import "server-only";
import { db } from "@/server/db/client";
import { endAllSessions } from "@/server/auth/session";
import { audit } from "@/server/audit";
import { sendEmail } from "@/server/email/send";
import { getEnv } from "@/server/env";
import { log } from "@/server/log";
import {
  auditRefusal,
  authorize,
  getAdminAccess,
  Refused,
  type Actor,
} from "@/server/authz/permissions";
import { assignableRoles, canGrant } from "@/server/services/roles";
import {
  createInvitation,
  hashInvitationToken,
  invitationLink,
  InvitationRefused,
  newInvitationToken,
} from "@/server/services/invitations";
import { consume } from "@/server/rate-limit";
import { isAllowedAdminEmail } from "@/lib/auth/email-domains";
import { INVITATION_TTL_HOURS } from "@/lib/auth/policy";
import {
  includesAll,
  OWNER_ROLE_KEY,
  rolePermissions,
  type Permission,
} from "@/lib/permissions/catalog";
import { forgetRememberedDevices } from "@/server/auth/device-trust";
import {
  createPasswordLink,
  PASSWORD_LINK_TTL_MINUTES,
  passwordLinkUrl,
} from "@/server/services/password-links";

/**
 * Staff management (guide A3, Step 1.3). Every action needs `admins.manage`
 * and a fresh step-up, writes an audit row with its reason, and follows the
 * Owner guards:
 *
 * - nobody acts on the Owner's account (disable, end sessions, change roles)
 *   but the Owner, and the Owner's roles change only by ownership transfer;
 * - nobody acts on their own account here (no self-lockout, no self-promotion);
 * - nobody acts on someone holding a permission they don't hold themselves,
 *   and nobody grants a role with a permission or credit limit beyond their own.
 *
 * Admins are never deleted, only disabled.
 */

export type AdminListItem = {
  id: string;
  email: string;
  name: string;
  status: "INVITED" | "ACTIVE" | "DISABLED";
  twoFactorEnabled: boolean;
  lastSignInAt: Date | null;
  createdAt: Date;
  disabledAt: Date | null;
  roles: { id: string; key: string; name: string }[];
  /**
   * The state of an INVITED account's latest invitation: `pending` (link
   * still works), `expired` (not accepted in time: can be renewed) or `none`
   * (revoked, or the account isn't INVITED).
   */
  invitation: { state: "pending" | "expired" | "none"; expiresAt: Date | null };
  activeSessions: number;
};

export async function listAdmins(): Promise<AdminListItem[]> {
  const now = new Date();
  const rows = await db.admin.findMany({
    orderBy: [{ createdAt: "asc" }],
    select: {
      id: true,
      email: true,
      name: true,
      status: true,
      twoFactorEnabled: true,
      lastSignInAt: true,
      createdAt: true,
      disabledAt: true,
      roles: {
        select: { role: { select: { id: true, key: true, name: true } } },
      },
      invitationAccepted: {
        where: { acceptedAt: null, revokedAt: null },
        select: { expiresAt: true, roleKeys: true },
        orderBy: { createdAt: "desc" },
        take: 1,
      },
      _count: { select: { sessions: { where: { expiresAt: { gt: now } } } } },
    },
  });
  const roleNames = new Map(
    (
      await db.role.findMany({ select: { id: true, key: true, name: true } })
    ).map((r) => [r.key, r])
  );
  return rows.map((a) => {
    const open = a.status === "INVITED" ? a.invitationAccepted[0] : undefined;
    const pending = open && open.expiresAt > now ? open : undefined;
    const roles =
      a.status === "INVITED"
        ? (pending?.roleKeys ?? [])
            .map((k) => roleNames.get(k))
            .filter((r) => r !== undefined)
        : a.roles.map((r) => r.role);
    return {
      id: a.id,
      email: a.email,
      name: a.name,
      status: a.status,
      twoFactorEnabled: a.twoFactorEnabled,
      lastSignInAt: a.lastSignInAt,
      createdAt: a.createdAt,
      disabledAt: a.disabledAt,
      roles,
      invitation: {
        state: !open ? "none" : pending ? "pending" : "expired",
        expiresAt: open?.expiresAt ?? null,
      },
      activeSessions: a._count.sessions,
    };
  });
}

function cleanReason(reason: string): string {
  const r = reason.trim();
  if (!r) throw new Refused("invalid", "Give a reason.");
  return r;
}

/**
 * The Owner guards and "only on people you outrank". Returns the target's
 * access. Refusals are audited.
 */
async function assertCanActOn(
  actor: Actor,
  targetId: string,
  action: string,
  perm: Permission
) {
  const target = await db.admin.findUnique({
    where: { id: targetId },
    select: { id: true, status: true },
  });
  if (!target)
    throw new Refused("not_found", "This staff account doesn't exist.");
  const refuse = async (
    code: "not_on_self" | "owner_protected" | "cannot_grant",
    message: string
  ) => {
    await auditRefusal(actor, action, perm, code, {
      targetType: "admin",
      targetId,
    });
    throw new Refused(code, message);
  };
  if (targetId === actor.id)
    await refuse(
      "not_on_self",
      "You can't do this to your own account. Ask another admin."
    );
  const targetAccess = await getAdminAccess(targetId);
  if (targetAccess.isOwner) {
    await refuse(
      "owner_protected",
      "Nobody can do this to the Owner's account. Ownership moves only by transfer."
    );
  }
  if (!includesAll(actor.access.permissions, targetAccess.permissions)) {
    await refuse(
      "cannot_grant",
      "This person has permissions you don't have, so you can't manage their account."
    );
  }
  return { target, targetAccess };
}

function auditOk(
  actor: Actor,
  action: string,
  targetId: string,
  reason: string,
  metadata?: Record<string, unknown>
) {
  return {
    adminId: actor.id,
    action,
    permission: "admins.manage" as const,
    targetType: "admin",
    targetId,
    reason,
    metadata: metadata ?? null,
    result: "ok" as const,
    requestId: actor.requestId,
    ip: actor.ip,
  };
}

// ── Invitations ─────────────────────────────────────────────────────────────

function invitationEmail(
  link: string,
  inviterName: string,
  roleNames: string[],
  expiresAt: Date
) {
  const env = getEnv();
  return {
    subject: "You're invited to Klecx Backoffice",
    text: [
      "Hello,",
      "",
      `${inviterName} invited you to Klecx Backoffice (${env.APP_ENV}), Vyraxity's internal admin console for Klecx.`,
      roleNames.length ? `Your roles: ${roleNames.join(", ")}.` : "",
      "",
      "Open this link to set your name and password, then set up two-factor sign-in with an authenticator app:",
      "",
      link,
      "",
      `The link works once and expires on ${expiresAt.toUTCString()}.`,
      "If you weren't expecting this, ignore this email.",
    ]
      .filter((line, i, all) => line !== "" || all[i - 1] !== "")
      .join("\n"),
  };
}

export async function inviteAdmin(
  actor: Actor,
  input: { email: string; roleIds: string[]; reason: string }
): Promise<{
  adminId: string;
  expiresAt: Date;
  emailSent: boolean;
  link: string | null;
}> {
  await authorize(actor, "admins.manage", {
    action: "admin.invited",
    stepUp: true,
    targetType: "admin",
  });
  const reason = cleanReason(input.reason);
  if (input.roleIds.length === 0)
    throw new Refused("invalid", "Choose at least one role.");
  const roles = await assignableRoles(input.roleIds);
  if (!roles.every((r) => canGrant(actor.access, r))) {
    await auditRefusal(
      actor,
      "admin.invited",
      "admins.manage",
      "cannot_grant",
      { targetType: "admin" }
    );
    throw new Refused(
      "cannot_grant",
      "You can only give roles whose permissions you have yourself."
    );
  }

  let created;
  try {
    created = await createInvitation({
      email: input.email,
      roleKeys: roles.map((r) => r.key),
      invitedById: actor.id,
    });
  } catch (err) {
    if (err instanceof InvitationRefused) {
      if (err.code === "email_not_allowed")
        throw new Refused(
          "invalid",
          "This email address isn't on an allowed domain."
        );
      if (err.code === "already_admin")
        throw new Refused(
          "conflict",
          "This person already has a staff account."
        );
      throw new Refused("invalid", "This invitation can't be created.");
    }
    throw err;
  }

  await audit(
    auditOk(actor, "admin.invited", created.adminId, reason, {
      invitationId: created.invitationId,
      roleKeys: roles.map((r) => r.key),
    })
  );
  const inviter = await db.admin.findUnique({
    where: { id: actor.id },
    select: { name: true, email: true },
  });
  const email = invitationEmail(
    created.link,
    inviter?.name || "An admin",
    roles.map((r) => r.name),
    created.expiresAt
  );
  const to = (
    await db.admin.findUniqueOrThrow({
      where: { id: created.adminId },
      select: { email: true },
    })
  ).email;
  const emailSent = await sendEmail({ to, ...email });
  // The link is shown to the inviter only if the email couldn't be sent.
  return {
    adminId: created.adminId,
    expiresAt: created.expiresAt,
    emailSent,
    link: emailSent ? null : created.link,
  };
}

export async function revokeInvitation(
  actor: Actor,
  adminId: string,
  reasonInput: string
): Promise<void> {
  await authorize(actor, "admins.manage", {
    action: "admin.invitation_revoked",
    stepUp: true,
    targetType: "admin",
    targetId: adminId,
  });
  const reason = cleanReason(reasonInput);
  const admin = await db.admin.findUnique({
    where: { id: adminId },
    select: { status: true },
  });
  if (!admin)
    throw new Refused("not_found", "This staff account doesn't exist.");
  if (admin.status !== "INVITED")
    throw new Refused("conflict", "This invitation was already accepted.");
  const pending = await db.adminInvitation.findMany({
    where: { adminId, acceptedAt: null, revokedAt: null },
    select: { roleKeys: true },
  });
  if (
    pending.some((p) => p.roleKeys.includes(OWNER_ROLE_KEY)) &&
    !actor.access.isOwner
  ) {
    await auditRefusal(
      actor,
      "admin.invitation_revoked",
      "admins.manage",
      "owner_protected",
      { targetType: "admin", targetId: adminId }
    );
    throw new Refused(
      "owner_protected",
      "Only the Owner's own setup can change the Owner's invitation."
    );
  }
  await db.$transaction(async (tx) => {
    await tx.adminInvitation.updateMany({
      where: { adminId, acceptedAt: null, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await audit(
      auditOk(actor, "admin.invitation_revoked", adminId, reason),
      tx
    );
  });
}

/**
 * Sends a not-yet-accepted invitation again.
 *
 * - `resend`: the invitation is still valid (someone didn't get the email).
 *   A new link is issued with the **same** expiry; the old link stops working
 *   (only the token's hash is stored, so the old link can't be sent again).
 * - `renew`: the invitation **expired** without being accepted. A new link is
 *   issued, valid for another 48 hours.
 *
 * Revoked and accepted invitations can't be resent or renewed (invite again).
 * The roles stay those of the original invitation; the sender must be able
 * to give them. The Owner's invitation is handled by `bootstrap:owner`.
 */
export async function reissueInvitation(
  actor: Actor,
  adminId: string,
  mode: "resend" | "renew",
  reasonInput: string
): Promise<{
  expiresAt: Date;
  emailSent: boolean;
  link: string | null;
}> {
  const action =
    mode === "resend" ? "admin.invitation_resent" : "admin.invitation_renewed";
  await authorize(actor, "admins.manage", {
    action,
    stepUp: true,
    targetType: "admin",
    targetId: adminId,
  });
  const reason = cleanReason(reasonInput);
  const admin = await db.admin.findUnique({
    where: { id: adminId },
    select: { status: true, email: true },
  });
  if (!admin)
    throw new Refused("not_found", "This staff account doesn't exist.");
  if (admin.status !== "INVITED")
    throw new Refused("conflict", "This invitation was already accepted.");
  const inv = await db.adminInvitation.findFirst({
    where: { adminId, acceptedAt: null, revokedAt: null },
    orderBy: { createdAt: "desc" },
    select: { id: true, roleKeys: true, expiresAt: true },
  });
  if (!inv)
    throw new Refused(
      "conflict",
      "This invitation was revoked. Invite them again instead."
    );
  const now = new Date();
  const expired = inv.expiresAt <= now;
  if (mode === "resend" && expired)
    throw new Refused(
      "conflict",
      "This invitation has expired. Renew it instead."
    );
  if (mode === "renew" && !expired)
    throw new Refused(
      "conflict",
      "This invitation hasn't expired yet. Resend it instead."
    );
  if (inv.roleKeys.includes(OWNER_ROLE_KEY)) {
    await auditRefusal(actor, action, "admins.manage", "owner_protected", {
      targetType: "admin",
      targetId: adminId,
    });
    throw new Refused(
      "owner_protected",
      "The Owner's invitation is sent with the bootstrap script, not from here."
    );
  }
  const roles = await db.role.findMany({
    where: { key: { in: inv.roleKeys } },
  });
  if (
    roles.length !== inv.roleKeys.length ||
    !roles.every((r) => canGrant(actor.access, r))
  ) {
    await auditRefusal(actor, action, "admins.manage", "cannot_grant", {
      targetType: "admin",
      targetId: adminId,
    });
    throw new Refused(
      "cannot_grant",
      "This invitation gives roles with permissions you don't have."
    );
  }
  if (!isAllowedAdminEmail(admin.email, getEnv().ALLOWED_ADMIN_EMAIL_DOMAINS))
    throw new Refused(
      "invalid",
      "This email address isn't on an allowed domain any more. Revoke the invitation."
    );
  const limited = await consume("invitation:resend", adminId);
  if (!limited.ok)
    throw new Refused(
      "conflict",
      "This invitation was sent several times in the last hour. Try again later."
    );

  const token = newInvitationToken();
  const expiresAt =
    mode === "renew"
      ? new Date(now.getTime() + INVITATION_TTL_HOURS * 60 * 60 * 1000)
      : inv.expiresAt;
  await db.$transaction(async (tx) => {
    // Only if nothing changed since it was read (accepted, revoked, expired).
    const updated = await tx.adminInvitation.updateMany({
      where: {
        id: inv.id,
        acceptedAt: null,
        revokedAt: null,
        expiresAt: expired ? { lte: now } : { gt: now },
      },
      data: { tokenHash: hashInvitationToken(token), expiresAt },
    });
    if (updated.count !== 1)
      throw new Refused(
        "conflict",
        "This invitation changed meanwhile. Reload the page."
      );
    await audit(
      auditOk(actor, action, adminId, reason, { invitationId: inv.id }),
      tx
    );
  });

  const sender = await db.admin.findUnique({
    where: { id: actor.id },
    select: { name: true },
  });
  const link = invitationLink(token);
  const emailSent = await sendEmail({
    to: admin.email,
    ...invitationEmail(
      link,
      sender?.name || "An admin",
      roles.map((r) => r.name),
      expiresAt
    ),
  });
  return { expiresAt, emailSent, link: emailSent ? null : link };
}

// ── Disable, enable, sessions ───────────────────────────────────────────────

export async function disableAdmin(
  actor: Actor,
  targetId: string,
  reasonInput: string
): Promise<void> {
  await authorize(actor, "admins.manage", {
    action: "admin.disabled",
    stepUp: true,
    targetType: "admin",
    targetId,
  });
  const reason = cleanReason(reasonInput);
  const { target } = await assertCanActOn(
    actor,
    targetId,
    "admin.disabled",
    "admins.manage"
  );
  if (target.status === "DISABLED")
    throw new Refused("conflict", "This account is already disabled.");
  if (target.status === "INVITED")
    throw new Refused("conflict", "Revoke the invitation instead.");
  let ended = 0;
  await db.$transaction(async (tx) => {
    await tx.admin.update({
      where: { id: targetId },
      data: {
        status: "DISABLED",
        disabledAt: new Date(),
        disabledById: actor.id,
      },
    });
    ended = (await tx.session.deleteMany({ where: { userId: targetId } }))
      .count;
    await forgetRememberedDevices(targetId, tx);
    await audit(
      auditOk(actor, "admin.disabled", targetId, reason, {
        sessionsEnded: ended,
      }),
      tx
    );
  });
  log.info(
    { adminId: actor.id, targetId, sessionsEnded: ended },
    "admin_disabled"
  );
}

export async function enableAdmin(
  actor: Actor,
  targetId: string,
  reasonInput: string
): Promise<void> {
  await authorize(actor, "admins.manage", {
    action: "admin.enabled",
    stepUp: true,
    targetType: "admin",
    targetId,
  });
  const reason = cleanReason(reasonInput);
  const { target } = await assertCanActOn(
    actor,
    targetId,
    "admin.enabled",
    "admins.manage"
  );
  if (target.status !== "DISABLED")
    throw new Refused("conflict", "This account isn't disabled.");
  await db.$transaction(async (tx) => {
    await tx.admin.update({
      where: { id: targetId },
      data: { status: "ACTIVE", disabledAt: null, disabledById: null },
    });
    await audit(auditOk(actor, "admin.enabled", targetId, reason), tx);
  });
}

export async function endAdminSessions(
  actor: Actor,
  targetId: string,
  reasonInput: string
): Promise<number> {
  await authorize(actor, "admins.manage", {
    action: "admin.sessions_ended",
    stepUp: true,
    targetType: "admin",
    targetId,
  });
  const reason = cleanReason(reasonInput);
  await assertCanActOn(
    actor,
    targetId,
    "admin.sessions_ended",
    "admins.manage"
  );
  const ended = await endAllSessions(targetId);
  await audit(
    auditOk(actor, "admin.sessions_ended", targetId, reason, {
      sessionsEnded: ended,
    })
  );
  return ended;
}

/**
 * A staff member lost their authenticator (guide Step 7.3, `docs/runbook.md`):
 * removes their two-factor secret and backup codes, ends every session and
 * forgets their remembered devices. Their next sign-in with the password goes
 * to the two-factor setup page, like a new account. Their password is kept.
 * Same guards as the other actions: never the Owner (the Owner's two-factor is
 * reset only by `scripts/reset-two-factor.mjs`, run by whoever controls the
 * environment), never oneself. The person is emailed, so a reset they didn't
 * ask for is noticed.
 */
export async function resetAdminTwoFactor(
  actor: Actor,
  targetId: string,
  reasonInput: string
): Promise<{ sessionsEnded: number }> {
  await authorize(actor, "admins.manage", {
    action: "admin.two_factor_reset",
    stepUp: true,
    targetType: "admin",
    targetId,
  });
  const reason = cleanReason(reasonInput);
  const { target } = await assertCanActOn(
    actor,
    targetId,
    "admin.two_factor_reset",
    "admins.manage"
  );
  if (target.status !== "ACTIVE")
    throw new Refused(
      "conflict",
      "Only an active account's two-factor can be reset."
    );
  let sessionsEnded = 0;
  const admin = await db.$transaction(async (tx) => {
    const row = await tx.admin.findUniqueOrThrow({
      where: { id: targetId },
      select: { email: true, name: true, twoFactorEnabled: true },
    });
    if (!row.twoFactorEnabled)
      throw new Refused(
        "conflict",
        "Two-factor isn't set up on this account: they set it up at their next sign-in."
      );
    await tx.twoFactor.deleteMany({ where: { userId: targetId } });
    await tx.admin.update({
      where: { id: targetId },
      data: { twoFactorEnabled: false },
    });
    sessionsEnded = (
      await tx.session.deleteMany({ where: { userId: targetId } })
    ).count;
    await forgetRememberedDevices(targetId, tx);
    await audit(
      auditOk(actor, "admin.two_factor_reset", targetId, reason, {
        sessionsEnded,
      }),
      tx
    );
    return row;
  });
  log.info(
    { adminId: actor.id, targetId, sessionsEnded },
    "admin_two_factor_reset"
  );
  const env = getEnv();
  const by = await db.admin.findUnique({
    where: { id: actor.id },
    select: { name: true },
  });
  await sendEmail({
    to: admin.email,
    subject: "Your Klecx Backoffice two-factor was reset",
    text: [
      `Hello ${admin.name || "there"},`,
      "",
      `${by?.name || "An admin"} reset the two-factor sign-in of your Klecx Backoffice (${env.APP_ENV}) account and signed you out everywhere.`,
      "",
      "Sign in with your password: you'll be asked to set up two-factor again with your authenticator app, and to save new backup codes. Your old codes no longer work.",
      "",
      "If you didn't ask for this, tell the owner of the backoffice at once.",
      "",
      env.APP_URL,
    ].join("\n"),
  });
  return { sessionsEnded };
}

/**
 * A staff member forgot their password (`docs/runbook.md` §5): emails them a
 * link to set a new one, valid 1 hour, used once (`server/services/password-links.ts`).
 * Their two-factor stays, so the link alone signs nobody in. The link is only
 * emailed, never shown to the sender. Same guards as the other actions: never
 * the Owner (`scripts/password-link.mjs`), never oneself; 5 an hour per person.
 */
export async function sendAdminPasswordLink(
  actor: Actor,
  targetId: string,
  reasonInput: string
): Promise<{ expiresAt: Date; emailSent: boolean }> {
  await authorize(actor, "admins.manage", {
    action: "admin.password_link_sent",
    stepUp: true,
    targetType: "admin",
    targetId,
  });
  const reason = cleanReason(reasonInput);
  const { target } = await assertCanActOn(
    actor,
    targetId,
    "admin.password_link_sent",
    "admins.manage"
  );
  if (target.status !== "ACTIVE")
    throw new Refused(
      "conflict",
      "Only an active account gets a password link (an invited person uses their invitation)."
    );
  const limited = await consume("password_link:send", targetId);
  if (!limited.ok)
    throw new Refused(
      "conflict",
      "Several password links were sent to this person in the last hour. Try again later."
    );
  const admin = await db.admin.findUniqueOrThrow({
    where: { id: targetId },
    select: { email: true, name: true },
  });
  const { token, expiresAt } = await db.$transaction(async (tx) => {
    const link = await createPasswordLink(targetId, tx);
    await audit(
      auditOk(actor, "admin.password_link_sent", targetId, reason),
      tx
    );
    return link;
  });
  const by = await db.admin.findUnique({
    where: { id: actor.id },
    select: { name: true },
  });
  const env = getEnv();
  const emailSent = await sendEmail({
    to: admin.email,
    subject: "Set a new Klecx Backoffice password",
    text: [
      `Hello ${admin.name || "there"},`,
      "",
      `${by?.name || "An admin"} sent you a link to set a new password for your Klecx Backoffice (${env.APP_ENV}) account. It works once, within ${PASSWORD_LINK_TTL_MINUTES} minutes:`,
      "",
      passwordLinkUrl(token),
      "",
      "Setting a new password signs you out everywhere. You'll still sign in with your authenticator app.",
      "",
      "If you didn't ask for this, ignore this email and tell the owner of the backoffice.",
    ].join("\n"),
  });
  return { expiresAt, emailSent };
}

// ── Roles ───────────────────────────────────────────────────────────────────

export async function setAdminRoles(
  actor: Actor,
  targetId: string,
  input: { roleIds: string[]; reason: string }
): Promise<void> {
  await authorize(actor, "admins.manage", {
    action: "admin.roles_changed",
    stepUp: true,
    targetType: "admin",
    targetId,
  });
  const reason = cleanReason(input.reason);
  const { target } = await assertCanActOn(
    actor,
    targetId,
    "admin.roles_changed",
    "admins.manage"
  );
  if (target.status === "INVITED") {
    throw new Refused(
      "conflict",
      "Roles of a pending invitation can't change: revoke it and invite again."
    );
  }
  if (input.roleIds.length === 0)
    throw new Refused(
      "invalid",
      "Keep at least one role (disable the account instead)."
    );

  const wanted = await assignableRoles(input.roleIds);
  const current = await db.adminRole.findMany({
    where: { adminId: targetId },
    include: { role: true },
  });
  const currentIds = new Set(current.map((c) => c.roleId));
  const wantedIds = new Set(wanted.map((w) => w.id));
  const added = wanted.filter((w) => !currentIds.has(w.id));
  const removed = current.filter((c) => !wantedIds.has(c.roleId));
  if (added.length === 0 && removed.length === 0) return;

  // Giving or taking away a role is only for someone who could hold it.
  const touched = [
    ...added,
    ...removed.map((r) => ({
      ...r.role,
      permissions: rolePermissions(r.role),
    })),
  ];
  const allowed = touched.every((r) => canGrant(actor.access, r));
  if (!allowed) {
    await auditRefusal(
      actor,
      "admin.roles_changed",
      "admins.manage",
      "cannot_grant",
      { targetType: "admin", targetId }
    );
    throw new Refused(
      "cannot_grant",
      "You can only give or take away roles whose permissions you have yourself."
    );
  }

  await db.$transaction(async (tx) => {
    if (removed.length) {
      await tx.adminRole.deleteMany({
        where: {
          adminId: targetId,
          roleId: { in: removed.map((r) => r.roleId) },
        },
      });
    }
    if (added.length) {
      await tx.adminRole.createMany({
        data: added.map((r) => ({
          adminId: targetId,
          roleId: r.id,
          grantedById: actor.id,
        })),
      });
    }
    await audit(
      auditOk(actor, "admin.roles_changed", targetId, reason, {
        added: added.map((r) => r.key),
        removed: removed.map((r) => r.role.key),
      }),
      tx
    );
  });
}
