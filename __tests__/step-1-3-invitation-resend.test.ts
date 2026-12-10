import { db } from "@/server/db/client";
import { resetDb } from "@/test-utils/db";
import { makeActor, staff } from "@/test-utils/actors";
import { resetMemoryLimits } from "@/server/rate-limit";
import { testOutbox } from "@/server/email/send";
import {
  inviteAdmin,
  listAdmins,
  reissueInvitation,
  revokeInvitation,
} from "@/server/services/admins";
import { createCustomRole } from "@/server/services/roles";
import {
  acceptInvitation,
  createInvitation,
  findOpenInvitation,
} from "@/server/services/invitations";

/** Resending (still valid) and renewing (expired, never accepted) an invitation. */

const PASSWORD = "a-long-staff-password-42";

beforeEach(async () => {
  await resetDb();
  resetMemoryLimits();
  testOutbox.length = 0;
});

afterAll(async () => {
  await db.$disconnect();
});

function tokenFromEmail(text: string) {
  return /\/invitation\/([\w-]+)/.exec(text)![1]!;
}

async function invite() {
  const { actor } = await staff(["owner"]);
  const res = await inviteAdmin(actor, {
    email: "sam@example.com",
    roleIds: ["support"],
    reason: "New hire",
  });
  const firstToken = tokenFromEmail(testOutbox[0]!.text);
  testOutbox.length = 0;
  return { actor, adminId: res.adminId, firstToken, expiresAt: res.expiresAt };
}

async function expire(adminId: string) {
  await db.adminInvitation.updateMany({
    where: { adminId },
    data: { expiresAt: new Date(Date.now() - 60_000) },
  });
}

describe("resend", () => {
  it("emails a new link with the same expiry; the old link stops working", async () => {
    const { actor, adminId, firstToken, expiresAt } = await invite();
    const res = await reissueInvitation(
      actor,
      adminId,
      "resend",
      "Not received"
    );
    expect(res).toMatchObject({ emailSent: true, link: null });
    expect(res.expiresAt.getTime()).toBe(expiresAt.getTime());

    expect(testOutbox).toHaveLength(1);
    expect(testOutbox[0]).toMatchObject({ to: "sam@example.com" });
    expect(testOutbox[0]!.text).toContain("Your roles: Support.");
    const newToken = tokenFromEmail(testOutbox[0]!.text);
    expect(newToken).not.toBe(firstToken);

    expect(await findOpenInvitation(firstToken)).toBeNull();
    expect(await findOpenInvitation(newToken)).not.toBeNull();
    // Still one invitation row.
    expect(await db.adminInvitation.count({ where: { adminId } })).toBe(1);

    const row = await db.adminAuditLog.findFirst({
      where: { action: "admin.invitation_resent", result: "ok" },
    });
    expect(row).toMatchObject({
      adminId: actor.id,
      targetId: adminId,
      reason: "Not received",
    });

    await acceptInvitation({
      token: newToken,
      name: "Sam",
      password: PASSWORD,
    });
    expect((await listAdmins()).find((a) => a.id === adminId)).toMatchObject({
      status: "ACTIVE",
      roles: [{ key: "support" }],
    });
  });

  it("is refused once the invitation has expired (renew it instead)", async () => {
    const { actor, adminId } = await invite();
    await expire(adminId);
    await expect(
      reissueInvitation(actor, adminId, "resend", "r")
    ).rejects.toMatchObject({ code: "conflict" });
    expect(testOutbox).toHaveLength(0);
  });

  it("is limited to 5 per hour per invited person", async () => {
    const { actor, adminId } = await invite();
    for (let i = 0; i < 5; i++)
      await reissueInvitation(actor, adminId, "resend", "r");
    await expect(
      reissueInvitation(actor, adminId, "resend", "r")
    ).rejects.toMatchObject({ code: "conflict" });
    expect(testOutbox).toHaveLength(5);
  });
});

describe("renew", () => {
  it("only for an expired invitation: a new link valid 48 hours", async () => {
    const { actor, adminId, firstToken } = await invite();
    await expect(
      reissueInvitation(actor, adminId, "renew", "r")
    ).rejects.toMatchObject({ code: "conflict" });

    await expire(adminId);
    expect(
      (await listAdmins()).find((a) => a.id === adminId)?.invitation
    ).toMatchObject({ state: "expired" });

    const before = Date.now();
    const res = await reissueInvitation(actor, adminId, "renew", "Was away");
    const hours = (res.expiresAt.getTime() - before) / 3_600_000;
    expect(hours).toBeGreaterThan(47.9);
    expect(hours).toBeLessThanOrEqual(48.01);

    const newToken = tokenFromEmail(testOutbox[0]!.text);
    expect(await findOpenInvitation(firstToken)).toBeNull();
    expect(await findOpenInvitation(newToken)).not.toBeNull();
    expect(
      (await listAdmins()).find((a) => a.id === adminId)?.invitation
    ).toMatchObject({ state: "pending" });
    expect(
      await db.adminAuditLog.count({
        where: { action: "admin.invitation_renewed", result: "ok" },
      })
    ).toBe(1);
  });

  it("not for a revoked or accepted invitation", async () => {
    const { actor, adminId } = await invite();
    await revokeInvitation(actor, adminId, "Wrong person");
    expect(
      (await listAdmins()).find((a) => a.id === adminId)?.invitation
    ).toMatchObject({ state: "none" });
    for (const mode of ["resend", "renew"] as const)
      await expect(
        reissueInvitation(actor, adminId, mode, "r")
      ).rejects.toMatchObject({ code: "conflict" });

    // Accepted: the account is ACTIVE.
    const other = await inviteAdmin(actor, {
      email: "kim@example.com",
      roleIds: ["support"],
      reason: "r",
    });
    await acceptInvitation({
      token: tokenFromEmail(testOutbox.at(-1)!.text),
      name: "Kim",
      password: PASSWORD,
    });
    for (const mode of ["resend", "renew"] as const)
      await expect(
        reissueInvitation(actor, other.adminId, mode, "r")
      ).rejects.toMatchObject({ code: "conflict" });
  });
});

describe("guards", () => {
  it("needs a fresh step-up", async () => {
    const { actor, adminId } = await invite();
    const stale = await makeActor(actor.id, { stepUp: false });
    await expect(
      reissueInvitation(stale, adminId, "resend", "r")
    ).rejects.toMatchObject({ code: "step_up_required" });
  });

  it("the sender must be able to give the invitation's roles", async () => {
    const { actor: owner } = await staff(["owner"]);
    const role = await createCustomRole(owner, {
      name: "Readers",
      description: "",
      permissions: ["admins.read", "admins.manage", "users.read"],
      creditAdjustLimit: null,
      creditAdjustDailyLimit: null,
      reason: "r",
    });
    // An admin with only Readers can't resend a Billing invitation.
    const res = await inviteAdmin(owner, {
      email: "bill@example.com",
      roleIds: ["billing"],
      reason: "r",
    });
    const { key } = await db.role.findUniqueOrThrow({ where: { id: role.id } });
    const { actor: reader } = await staff([key]);
    await expect(
      reissueInvitation(reader, res.adminId, "resend", "r")
    ).rejects.toMatchObject({ code: "cannot_grant" });
  });

  it("the Owner's invitation isn't resent from the console", async () => {
    const { actor } = await staff(["admin"]);
    const { adminId } = await createInvitation({
      email: "owner@example.com",
      roleKeys: ["owner"],
      invitedById: null,
    });
    await expect(
      reissueInvitation(actor, adminId, "resend", "r")
    ).rejects.toMatchObject({ code: "owner_protected" });
  });
});
