import "server-only";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { db } from "@/server/db/client";
import { audit } from "@/server/audit";
import { sendEmail } from "@/server/email/send";
import { getEnv } from "@/server/env";
import { forgetRememberedDevices } from "@/server/auth/device-trust";
import { shouldRefusePassword } from "@/server/auth/pwned-passwords";
import {
  checkNewPassword,
  InvitationRefused,
} from "@/server/services/invitations";

/**
 * Links to set a new password (staff who forgot theirs; `docs/runbook.md` §5).
 * Sent by the Owner or an Admin from Admins → the person (`sendAdminPasswordLink()`
 * in `server/services/admins.ts`), or for the Owner by `scripts/password-link.mjs`.
 *
 * A link is a random token; only its SHA-256 is stored, in Better Auth's
 * `verifications` table (`identifier = staff-password:<hash>`, `value` = the
 * admin id), valid 1 hour, used once. A new link replaces the person's
 * earlier one. Using it sets the password, ends every session and forgets
 * remembered devices; **two-factor stays**, so the link alone never signs
 * anyone in.
 */

export const PASSWORD_LINK_TTL_MINUTES = 60;
export const PASSWORD_LINK_PREFIX = "staff-password:";

function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function passwordLinkUrl(token: string): string {
  return new URL(`/set-password/${token}`, getEnv().APP_URL).toString();
}

type Tx = Pick<typeof db, "verification">;

/** Replaces the admin's earlier link with a new one; returns the token (never stored). */
export async function createPasswordLink(
  adminId: string,
  tx: Tx = db
): Promise<{ token: string; expiresAt: Date }> {
  await tx.verification.deleteMany({
    where: { value: adminId, identifier: { startsWith: PASSWORD_LINK_PREFIX } },
  });
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + PASSWORD_LINK_TTL_MINUTES * 60_000);
  await tx.verification.create({
    data: {
      id: randomUUID(),
      identifier: `${PASSWORD_LINK_PREFIX}${hashToken(token)}`,
      value: adminId,
      expiresAt,
    },
  });
  return { token, expiresAt };
}

/** The account a link is for, while it is valid and the account active. */
export async function findPasswordLink(
  token: string
): Promise<{ adminId: string; email: string } | null> {
  if (!token || token.length > 200) return null;
  const row = await db.verification.findFirst({
    where: {
      identifier: `${PASSWORD_LINK_PREFIX}${hashToken(token)}`,
      expiresAt: { gt: new Date() },
    },
  });
  if (!row) return null;
  const admin = await db.admin.findUnique({
    where: { id: row.value },
    select: { id: true, email: true, status: true },
  });
  if (!admin || admin.status !== "ACTIVE") return null;
  return { adminId: admin.id, email: admin.email };
}

/** Sets the password with a link (used once). Throws `InvitationRefused` with the form's error codes. */
export async function setPasswordWithLink(input: {
  token: string;
  password: string;
}): Promise<{ adminId: string; email: string }> {
  const problem = checkNewPassword(input.password);
  if (problem) throw new InvitationRefused(problem);
  const link = await findPasswordLink(input.token);
  if (!link) throw new InvitationRefused("invalid_password_link");
  if (await shouldRefusePassword(input.password))
    throw new InvitationRefused("password_compromised");
  const passwordHash = await hashPassword(input.password);
  const identifier = `${PASSWORD_LINK_PREFIX}${hashToken(input.token)}`;
  let sessionsEnded = 0;
  await db.$transaction(async (tx) => {
    const claimed = await tx.verification.deleteMany({
      where: { identifier, value: link.adminId, expiresAt: { gt: new Date() } },
    });
    if (claimed.count !== 1)
      throw new InvitationRefused("invalid_password_link");
    const updated = await tx.account.updateMany({
      where: { userId: link.adminId, providerId: "credential" },
      data: { password: passwordHash },
    });
    if (updated.count === 0) {
      await tx.account.create({
        data: {
          id: randomUUID(),
          userId: link.adminId,
          accountId: link.adminId,
          providerId: "credential",
          password: passwordHash,
        },
      });
    }
    sessionsEnded = (
      await tx.session.deleteMany({ where: { userId: link.adminId } })
    ).count;
    await forgetRememberedDevices(link.adminId, tx);
    await audit(
      {
        adminId: link.adminId,
        action: "admin.password_set_by_link",
        targetType: "admin",
        targetId: link.adminId,
        metadata: { sessionsEnded },
        result: "ok",
      },
      tx
    );
  });
  const env = getEnv();
  await sendEmail({
    to: link.email,
    subject: "Your Klecx Backoffice password was changed",
    text: [
      "Hello,",
      "",
      `The password of your Klecx Backoffice (${env.APP_ENV}) account was just changed with a password link, and you were signed out everywhere.`,
      "",
      "If this wasn't you, tell the owner of the backoffice at once.",
      "",
      env.APP_URL,
    ].join("\n"),
  });
  return link;
}
