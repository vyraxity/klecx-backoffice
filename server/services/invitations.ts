import "server-only";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { db } from "@/server/db/client";
import { getEnv } from "@/server/env";
import { log } from "@/server/log";
import { audit } from "@/server/audit";
import { OWNER_ROLE_KEY } from "@/lib/permissions/catalog";
import { shouldRefusePassword } from "@/server/auth/pwned-passwords";
import { isAllowedAdminEmail, normalizeEmail } from "@/lib/auth/email-domains";
import {
  INVITATION_TTL_HOURS,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
} from "@/lib/auth/policy";

/**
 * Staff invitations (guide Step 1.2). There is no sign-up: an account exists
 * only once someone opens an invitation link, sets a name and a password, and
 * then sets up two-factor. Links last 48 hours and work once; only the
 * SHA-256 of the token is stored.
 *
 * `scripts/bootstrap-owner.mjs` creates the first (Owner) invitation with the
 * same rules. The console invites through `inviteAdmin()` (server/services/admins.ts),
 * which checks permissions and sends the email. An invitation carries role
 * keys; accepting it turns them into `admin_roles` rows (Step 1.3).
 */

export type InvitationError =
  | "email_not_allowed"
  | "owner_exists"
  | "unknown_role"
  | "already_admin"
  | "invalid_invitation"
  | "invalid_password_link"
  | "name_required"
  | "password_too_short"
  | "password_too_long"
  | "password_compromised";

export class InvitationRefused extends Error {
  constructor(readonly code: InvitationError) {
    super(code);
    this.name = "InvitationRefused";
  }
}

export function hashInvitationToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function newInvitationToken(): string {
  return randomBytes(32).toString("base64url");
}

export function invitationLink(token: string): string {
  return new URL(`/invitation/${token}`, getEnv().APP_URL).toString();
}

/** Whether the Owner exists (holds the `owner` role) or is invited (a pending, unexpired Owner invitation). */
export async function ownerExists(now = new Date()): Promise<boolean> {
  const holder = await db.adminRole.findFirst({
    where: { roleId: OWNER_ROLE_KEY },
    select: { adminId: true },
  });
  if (holder) return true;
  const pending = await db.adminInvitation.findFirst({
    where: {
      roleKeys: { has: OWNER_ROLE_KEY },
      revokedAt: null,
      acceptedAt: null,
      expiresAt: { gt: now },
    },
    select: { id: true },
  });
  return Boolean(pending);
}

/**
 * Creates an invitation for `email` with `roleKeys`, replacing that address's
 * earlier pending invitations. Returns the link (shown once; never stored).
 */
export async function createInvitation(input: {
  email: string;
  roleKeys: string[];
  invitedById: string | null;
}): Promise<{
  invitationId: string;
  adminId: string;
  link: string;
  expiresAt: Date;
}> {
  const email = normalizeEmail(input.email);
  if (!isAllowedAdminEmail(email, getEnv().ALLOWED_ADMIN_EMAIL_DOMAINS)) {
    throw new InvitationRefused("email_not_allowed");
  }
  const roleKeys = [...new Set(input.roleKeys)];
  if (roleKeys.length) {
    const known = await db.role.count({ where: { key: { in: roleKeys } } });
    if (known !== roleKeys.length) throw new InvitationRefused("unknown_role");
  }
  if (roleKeys.includes(OWNER_ROLE_KEY) && (await ownerExists()))
    throw new InvitationRefused("owner_exists");
  const token = newInvitationToken();
  const expiresAt = new Date(
    Date.now() + INVITATION_TTL_HOURS * 60 * 60 * 1000
  );

  const { invitationId, adminId } = await db.$transaction(async (tx) => {
    const existing = await tx.admin.findUnique({
      where: { email },
      select: { id: true, status: true },
    });
    if (existing && existing.status !== "INVITED")
      throw new InvitationRefused("already_admin");
    const adminId =
      existing?.id ??
      (
        await tx.admin.create({
          data: { id: randomUUID(), email, name: "", status: "INVITED" },
        })
      ).id;
    await tx.adminInvitation.updateMany({
      where: { email, acceptedAt: null, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    const inv = await tx.adminInvitation.create({
      data: {
        email,
        adminId,
        tokenHash: hashInvitationToken(token),
        invitedById: input.invitedById,
        roleKeys,
        expiresAt,
      },
      select: { id: true },
    });
    return { invitationId: inv.id, adminId };
  });

  log.info(
    { invitationId, invitedById: input.invitedById, roleKeys },
    "admin_invited"
  );
  return { invitationId, adminId, link: invitationLink(token), expiresAt };
}

/** The open invitation behind a link, or null (unknown, used, revoked, expired). */
export async function findOpenInvitation(token: string, now = new Date()) {
  if (!token || token.length > 200) return null;
  const inv = await db.adminInvitation.findUnique({
    where: { tokenHash: hashInvitationToken(token) },
    select: {
      id: true,
      email: true,
      adminId: true,
      roleKeys: true,
      invitedById: true,
      expiresAt: true,
      acceptedAt: true,
      revokedAt: true,
      admin: { select: { status: true } },
    },
  });
  if (!inv || inv.acceptedAt || inv.revokedAt || inv.expiresAt <= now)
    return null;
  if (!inv.adminId || inv.admin?.status !== "INVITED") return null;
  if (!isAllowedAdminEmail(inv.email, getEnv().ALLOWED_ADMIN_EMAIL_DOMAINS))
    return null;
  return {
    id: inv.id,
    email: inv.email,
    adminId: inv.adminId,
    roleKeys: inv.roleKeys,
    invitedById: inv.invitedById,
    expiresAt: inv.expiresAt,
  };
}

export function checkNewPassword(password: string): InvitationError | null {
  if (password.length < PASSWORD_MIN_LENGTH) return "password_too_short";
  if (password.length > PASSWORD_MAX_LENGTH) return "password_too_long";
  return null;
}

/**
 * Accepts an invitation: sets the name and password, activates the account
 * and gives it the invitation's roles (two-factor setup follows at the first
 * sign-in). The invitation is claimed atomically, so a link can't be used
 * twice even by two clicks at once. An Owner invitation is refused if someone
 * became Owner meanwhile.
 */
export async function acceptInvitation(input: {
  token: string;
  name: string;
  password: string;
}): Promise<{ adminId: string; email: string }> {
  const name = input.name.trim().slice(0, 100);
  if (!name) throw new InvitationRefused("name_required");
  const pwProblem = checkNewPassword(input.password);
  if (pwProblem) throw new InvitationRefused(pwProblem);

  const inv = await findOpenInvitation(input.token);
  if (!inv) throw new InvitationRefused("invalid_invitation");
  if (await shouldRefusePassword(input.password))
    throw new InvitationRefused("password_compromised");

  const passwordHash = await hashPassword(input.password);
  const now = new Date();
  await db.$transaction(async (tx) => {
    if (inv.roleKeys.includes(OWNER_ROLE_KEY)) {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('backoffice:owner'))`;
      const holder = await tx.adminRole.findFirst({
        where: { roleId: OWNER_ROLE_KEY },
        select: { adminId: true },
      });
      if (holder) throw new InvitationRefused("invalid_invitation");
    }
    const claimed = await tx.adminInvitation.updateMany({
      where: {
        id: inv.id,
        acceptedAt: null,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      data: { acceptedAt: now },
    });
    if (claimed.count !== 1) throw new InvitationRefused("invalid_invitation");
    const activated = await tx.admin.updateMany({
      where: { id: inv.adminId, status: "INVITED" },
      data: { name, status: "ACTIVE", emailVerified: true },
    });
    if (activated.count !== 1)
      throw new InvitationRefused("invalid_invitation");
    await tx.account.deleteMany({ where: { userId: inv.adminId } });
    await tx.account.create({
      data: {
        id: randomUUID(),
        userId: inv.adminId,
        accountId: inv.adminId,
        providerId: "credential",
        password: passwordHash,
      },
    });
    const roles = await tx.role.findMany({
      where: { key: { in: inv.roleKeys } },
      select: { id: true },
    });
    if (roles.length) {
      await tx.adminRole.createMany({
        data: roles.map((r) => ({
          adminId: inv.adminId,
          roleId: r.id,
          grantedById: inv.invitedById,
        })),
        skipDuplicates: true,
      });
    }
    await audit(
      {
        adminId: inv.adminId,
        action: "admin.invitation_accepted",
        targetType: "admin",
        targetId: inv.adminId,
        metadata: { invitationId: inv.id, roleKeys: inv.roleKeys },
        result: "ok",
      },
      tx
    );
  });

  log.info(
    { adminId: inv.adminId, invitationId: inv.id },
    "admin_invitation_accepted"
  );
  return { adminId: inv.adminId, email: inv.email };
}
