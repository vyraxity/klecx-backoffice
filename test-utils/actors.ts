import { randomUUID } from "node:crypto";
import { db } from "@/server/db/client";
import { getAdminAccess, type Actor } from "@/server/authz/permissions";

/** A staff account straight in the database (no password), with these roles. */
export async function makeAdmin(
  opts: {
    email?: string;
    name?: string;
    roleKeys?: string[];
    status?: "INVITED" | "ACTIVE" | "DISABLED";
  } = {}
): Promise<{ id: string; email: string }> {
  const id = randomUUID();
  const email = opts.email ?? `${id.slice(0, 8)}@example.com`;
  await db.admin.create({
    data: {
      id,
      email,
      name: opts.name ?? "Staff",
      status: opts.status ?? "ACTIVE",
      twoFactorEnabled: true,
    },
  });
  for (const key of opts.roleKeys ?? []) {
    const role = await db.role.findUniqueOrThrow({ where: { key } });
    await db.adminRole.create({ data: { adminId: id, roleId: role.id } });
  }
  return { id, email };
}

/** An `Actor` for `adminId` with a live session; `stepUp` = a fresh two-factor code on it. */
export async function makeActor(
  adminId: string,
  opts: { stepUp?: boolean } = {}
): Promise<Actor> {
  const sessionId = randomUUID();
  await db.session.create({
    data: {
      id: sessionId,
      userId: adminId,
      token: randomUUID(),
      expiresAt: new Date(Date.now() + 30 * 60 * 1000),
      stepUpAt: opts.stepUp === false ? null : new Date(),
    },
  });
  return {
    id: adminId,
    sessionId,
    access: await getAdminAccess(adminId),
    requestId: randomUUID(),
    ip: "local",
  };
}

/** An admin with these roles, and an actor for them. */
export async function staff(
  roleKeys: string[],
  opts: { stepUp?: boolean; email?: string; name?: string } = {}
) {
  const admin = await makeAdmin({ roleKeys, email: opts.email, name: opts.name });
  return { admin, actor: await makeActor(admin.id, opts) };
}

/**
 * A real signed-in staff member (invitation → password → two-factor), for
 * tests that go through cookies: returns its cookie jar and authenticator URI.
 */
export async function signedInStaff(email: string, roleKeys: string[]) {
  const { CookieJar, totpFromUri } = await import("@/test-utils/auth");
  const { acceptInvitation, createInvitation } =
    await import("@/server/services/invitations");
  const { confirmTwoFactorSetup, signInWithPassword, startTwoFactorSetup } =
    await import("@/server/auth/flows");
  const password = "a-long-staff-password-42";
  const { link } = await createInvitation({
    email,
    roleKeys,
    invitedById: null,
  });
  await acceptInvitation({
    token: link.split("/invitation/")[1]!,
    name: email.split("@")[0]!,
    password,
  });
  const jar = new CookieJar();
  const res = await signInWithPassword(email, password, jar.headers());
  jar.absorb(res.ok ? res.setCookie : null);
  const setup = await startTwoFactorSetup(password, jar.headers());
  if (!setup.ok) throw new Error(setup.error);
  const confirmed = await confirmTwoFactorSetup(
    await totpFromUri(setup.totpUri),
    jar.headers()
  );
  jar.absorb(confirmed.ok ? confirmed.setCookie : null);
  const admin = await db.admin.findUniqueOrThrow({ where: { email } });
  return { jar, admin, totpUri: setup.totpUri };
}
