import { db } from "@/server/db/client";
import { resetDb } from "@/test-utils/db";
import { makeActor, makeAdmin, staff } from "@/test-utils/actors";
import { resetMemoryLimits } from "@/server/rate-limit";
import { testOutbox } from "@/server/email/send";
import { getAdminAccess } from "@/server/authz/permissions";
import {
  disableAdmin,
  enableAdmin,
  endAdminSessions,
  inviteAdmin,
  listAdmins,
  revokeInvitation,
  setAdminRoles,
} from "@/server/services/admins";
import { createCustomRole, updateCustomRole } from "@/server/services/roles";
import {
  acceptInvitation,
  createInvitation,
  findOpenInvitation,
  ownerExists,
} from "@/server/services/invitations";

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

describe("invitations give roles on acceptance", () => {
  it("the owner invites a Support admin, who gets Support's permissions only once they accept", async () => {
    const { actor } = await staff(["owner"]);
    const res = await inviteAdmin(actor, {
      email: "Sam@Example.com",
      roleIds: ["support"],
      reason: "New support hire",
    });
    expect(res).toMatchObject({ emailSent: true, link: null });
    expect(testOutbox).toHaveLength(1);
    expect(testOutbox[0]).toMatchObject({
      to: "sam@example.com",
      subject: "You're invited to Klecx Backoffice",
    });
    expect(testOutbox[0]!.text).toContain("Your roles: Support.");

    // Pending: no roles yet, but the list shows what they'll get.
    expect((await getAdminAccess(res.adminId)).permissions.size).toBe(0);
    expect(
      (await listAdmins()).find((a) => a.id === res.adminId)
    ).toMatchObject({
      status: "INVITED",
      roles: [{ key: "support" }],
    });

    await acceptInvitation({
      token: tokenFromEmail(testOutbox[0]!.text),
      name: "Sam",
      password: PASSWORD,
    });
    const access = await getAdminAccess(res.adminId);
    expect(access.roleKeys).toEqual(["support"]);
    expect(access.permissions.has("users.read")).toBe(true);
    expect(access.permissions.has("admins.read")).toBe(false);
    expect(access).toMatchObject({
      creditAdjustLimit: 500,
      creditAdjustDailyLimit: 2000,
      isOwner: false,
    });

    const rows = await db.adminAuditLog.findMany({ orderBy: { id: "asc" } });
    expect(rows.map((r) => [r.action, r.result])).toEqual([
      ["admin.invited", "ok"],
      ["admin.invitation_accepted", "ok"],
    ]);
    expect(rows[0]).toMatchObject({
      adminId: actor.id,
      reason: "New support hire",
      targetId: res.adminId,
    });
    expect(JSON.stringify(rows)).not.toContain("sam@example.com");
  });

  it("the Owner role can't be given by invitation from the console", async () => {
    const { actor } = await staff(["owner"]);
    await expect(
      inviteAdmin(actor, {
        email: "x@example.com",
        roleIds: ["owner"],
        reason: "r",
      })
    ).rejects.toMatchObject({
      code: "invalid",
    });
  });

  it("an Owner invitation (bootstrap) gives the owner role; a second one is refused while an Owner exists", async () => {
    const { link } = await createInvitation({
      email: "o@example.com",
      roleKeys: ["owner"],
      invitedById: null,
    });
    await expect(
      createInvitation({
        email: "p@example.com",
        roleKeys: ["owner"],
        invitedById: null,
      })
    ).rejects.toThrow("owner_exists");
    const { adminId } = await acceptInvitation({
      token: link.split("/invitation/")[1]!,
      name: "O",
      password: PASSWORD,
    });
    expect((await getAdminAccess(adminId)).isOwner).toBe(true);
    expect(await ownerExists()).toBe(true);
    await expect(
      createInvitation({
        email: "p@example.com",
        roleKeys: ["owner"],
        invitedById: null,
      })
    ).rejects.toThrow("owner_exists");
  });

  it("an Owner invitation accepted after someone became Owner is refused (one Owner, enforced by the database too)", async () => {
    const { link } = await createInvitation({
      email: "o@example.com",
      roleKeys: ["owner"],
      invitedById: null,
    });
    await makeAdmin({ roleKeys: ["owner"] });
    await expect(
      acceptInvitation({
        token: link.split("/invitation/")[1]!,
        name: "O",
        password: PASSWORD,
      })
    ).rejects.toThrow("invalid_invitation");
    const other = await makeAdmin({ roleKeys: [] });
    await expect(
      db.adminRole.create({ data: { adminId: other.id, roleId: "owner" } })
    ).rejects.toThrow();
  });

  it("an unknown role key is refused", async () => {
    await expect(
      createInvitation({
        email: "o@example.com",
        roleKeys: ["nope"],
        invitedById: null,
      })
    ).rejects.toThrow("unknown_role");
  });

  it("nobody gives a role with permissions they don't have", async () => {
    const role = await createCustomRole((await staff(["owner"])).actor, {
      name: "People managers",
      permissions: ["admins.read", "admins.manage", "users.read"],
      creditAdjustLimit: null,
      creditAdjustDailyLimit: null,
      reason: "r",
    });
    const key = (await db.role.findUniqueOrThrow({ where: { id: role.id } }))
      .key;
    const { actor } = await staff([key]);
    await expect(
      inviteAdmin(actor, {
        email: "x@example.com",
        roleIds: ["support"],
        reason: "r",
      })
    ).rejects.toMatchObject({ code: "cannot_grant" });
    // A role within their own permissions is fine.
    await expect(
      inviteAdmin(actor, {
        email: "x@example.com",
        roleIds: [role.id],
        reason: "r",
      })
    ).resolves.toBeTruthy();
  });

  it("revoking a pending invitation closes the link", async () => {
    const { actor } = await staff(["owner"]);
    const res = await inviteAdmin(actor, {
      email: "x@example.com",
      roleIds: ["support"],
      reason: "r",
    });
    const token = tokenFromEmail(testOutbox[0]!.text);
    await revokeInvitation(actor, res.adminId, "Typo in the address");
    expect(await findOpenInvitation(token)).toBeNull();
  });
});

describe("Owner guards", () => {
  it("an Admin can't disable, end sessions of, or change roles of the Owner; nor can anyone else", async () => {
    const { admin: owner } = await staff(["owner"]);
    const { actor: admin } = await staff(["admin"]);
    await expect(disableAdmin(admin, owner.id, "r")).rejects.toMatchObject({
      code: "owner_protected",
    });
    await expect(endAdminSessions(admin, owner.id, "r")).rejects.toMatchObject({
      code: "owner_protected",
    });
    await expect(
      setAdminRoles(admin, owner.id, { roleIds: ["admin"], reason: "r" })
    ).rejects.toMatchObject({
      code: "owner_protected",
    });
    expect(
      await db.admin.findUniqueOrThrow({ where: { id: owner.id } })
    ).toMatchObject({ status: "ACTIVE" });
    expect(
      await db.adminAuditLog.count({
        where: { adminId: admin.id, result: "refused" },
      })
    ).toBe(3);
  });

  it("nobody acts on their own account (the Owner included)", async () => {
    const { actor: owner } = await staff(["owner"]);
    await expect(disableAdmin(owner, owner.id, "r")).rejects.toMatchObject({
      code: "not_on_self",
    });
    await expect(
      setAdminRoles(owner, owner.id, { roleIds: ["admin"], reason: "r" })
    ).rejects.toMatchObject({
      code: "not_on_self",
    });
  });

  it("the Owner role can't be assigned", async () => {
    const { actor: owner } = await staff(["owner"]);
    const { admin: a } = await staff(["admin"]);
    await expect(
      setAdminRoles(owner, a.id, { roleIds: ["owner"], reason: "r" })
    ).rejects.toMatchObject({ code: "invalid" });
  });

  it("an Admin manages other staff, other Admins included", async () => {
    const { actor: admin } = await staff(["admin"]);
    const { admin: other } = await staff(["admin"]);
    const { admin: support } = await staff(["support"]);
    await setAdminRoles(admin, support.id, {
      roleIds: ["support", "billing"],
      reason: "Covers billing too",
    });
    expect((await getAdminAccess(support.id)).roleKeys).toEqual([
      "billing",
      "support",
    ]);
    await disableAdmin(admin, other.id, "Left");
    await enableAdmin(admin, other.id, "Came back");
    expect(
      await db.admin.findUniqueOrThrow({ where: { id: other.id } })
    ).toMatchObject({ status: "ACTIVE" });
    const actions = (
      await db.adminAuditLog.findMany({
        where: { adminId: admin.id },
        orderBy: { id: "asc" },
      })
    ).map((r) => r.action);
    expect(actions).toEqual([
      "admin.roles_changed",
      "admin.disabled",
      "admin.enabled",
    ]);
  });

  it("someone with admins.manage can't act on a person holding permissions they don't have", async () => {
    const { actor: owner } = await staff(["owner"]);
    const role = await createCustomRole(owner, {
      name: "Staff managers",
      permissions: ["admins.read", "admins.manage", "users.read"],
      creditAdjustLimit: null,
      creditAdjustDailyLimit: null,
      reason: "r",
    });
    const key = (await db.role.findUniqueOrThrow({ where: { id: role.id } }))
      .key;
    const { actor: manager } = await staff([key]);
    const { admin: billing } = await staff(["billing"]);
    await expect(disableAdmin(manager, billing.id, "r")).rejects.toMatchObject({
      code: "cannot_grant",
    });
  });

  it("disabling ends every session and is refused without step-up", async () => {
    const { admin: a } = await staff(["admin"]);
    const target = await staff(["support"]);
    const noStepUp = await makeActor(a.id, { stepUp: false });
    await expect(
      disableAdmin(noStepUp, target.admin.id, "r")
    ).rejects.toMatchObject({ code: "step_up_required" });
    await db.session.update({
      where: { id: noStepUp.sessionId },
      data: { stepUpAt: new Date(Date.now() - 6 * 60 * 1000) },
    });
    await expect(
      disableAdmin(noStepUp, target.admin.id, "r")
    ).rejects.toMatchObject({ code: "step_up_required" });

    const fresh = await makeActor(a.id);
    await disableAdmin(fresh, target.admin.id, "Lost laptop");
    expect(await db.session.count({ where: { userId: target.admin.id } })).toBe(
      0
    );
  });

  it("a reason is required", async () => {
    const { actor } = await staff(["admin"]);
    const { admin: t } = await staff(["support"]);
    await expect(disableAdmin(actor, t.id, "   ")).rejects.toMatchObject({
      code: "invalid",
    });
  });
});

describe("custom roles", () => {
  it("are created and edited within the editor's permissions; built-in ones can't be edited", async () => {
    const { actor: owner } = await staff(["owner"]);
    const { id } = await createCustomRole(owner, {
      name: "Night support",
      description: "Weekend cover",
      permissions: [
        "users.read",
        "support.read",
        "credits.adjust",
        "credits.read",
      ],
      creditAdjustLimit: 200,
      creditAdjustDailyLimit: 500,
      reason: "Weekend rota",
    });
    await expect(
      updateCustomRole(owner, "support", {
        name: "Support",
        permissions: ["users.read"],
        creditAdjustLimit: null,
        creditAdjustDailyLimit: null,
        reason: "r",
      })
    ).rejects.toMatchObject({ code: "invalid" });

    // An Admin edits it; its credit limit goes with credits.adjust.
    const { actor: admin } = await staff(["admin"]);
    await updateCustomRole(admin, id, {
      name: "Night support",
      permissions: ["users.read", "support.read"],
      creditAdjustLimit: 100,
      creditAdjustDailyLimit: null,
      reason: "No more credit changes",
    });
    const row = await db.role.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({
      permissions: ["users.read", "support.read"],
      creditAdjustLimit: null,
    });
    const audit = await db.adminAuditLog.findFirstOrThrow({
      where: { action: "role.updated", result: "ok" },
    });
    expect(audit.metadata).toMatchObject({
      removed: ["credits.adjust", "credits.read"],
      added: [],
    });
  });

  it("can't hold ownership.transfer, unknown permissions, or limits above 5,000 / the editor's own", async () => {
    const { actor: owner } = await staff(["owner"]);
    const base = { name: "R", creditAdjustDailyLimit: null, reason: "r" };
    await expect(
      createCustomRole(owner, {
        ...base,
        permissions: ["ownership.transfer"],
        creditAdjustLimit: null,
      })
    ).rejects.toMatchObject({ code: "invalid" });
    await expect(
      createCustomRole(owner, {
        ...base,
        permissions: ["users.nope"],
        creditAdjustLimit: null,
      })
    ).rejects.toMatchObject({
      code: "invalid",
    });
    await expect(
      createCustomRole(owner, {
        ...base,
        permissions: ["credits.adjust"],
        creditAdjustLimit: 5001,
      })
    ).rejects.toMatchObject({ code: "invalid" });

    const { id } = await createCustomRole(owner, {
      name: "Role managers",
      permissions: ["admins.manage", "credits.adjust"],
      creditAdjustLimit: 300,
      creditAdjustDailyLimit: 300,
      reason: "r",
    });
    const key = (await db.role.findUniqueOrThrow({ where: { id } })).key;
    const { actor: manager } = await staff([key]);
    await expect(
      createCustomRole(manager, {
        ...base,
        name: "Bigger",
        permissions: ["credits.adjust"],
        creditAdjustLimit: 400,
        creditAdjustDailyLimit: 400,
      })
    ).rejects.toMatchObject({ code: "cannot_grant" });
    await expect(
      createCustomRole(manager, {
        ...base,
        name: "No daily",
        permissions: ["credits.adjust"],
        creditAdjustLimit: 100,
      })
    ).rejects.toMatchObject({ code: "cannot_grant" });
    await expect(
      createCustomRole(manager, {
        ...base,
        name: "Readers",
        permissions: ["users.read"],
        creditAdjustLimit: null,
      })
    ).rejects.toMatchObject({ code: "cannot_grant" });
  });

  it("names are unique (case-insensitive)", async () => {
    const { actor: owner } = await staff(["owner"]);
    await expect(
      createCustomRole(owner, {
        name: "support",
        permissions: ["users.read"],
        creditAdjustLimit: null,
        creditAdjustDailyLimit: null,
        reason: "r",
      })
    ).rejects.toMatchObject({ code: "conflict" });
  });

  it("several roles: permissions are the union and the credit limit the highest", async () => {
    const { admin } = await staff(["support", "operations"]);
    const access = await getAdminAccess(admin.id);
    expect(access.permissions.has("jobs.run")).toBe(true);
    expect(access.permissions.has("credits.adjust")).toBe(true);
    expect(access.creditAdjustLimit).toBe(500);
    const { admin: both } = await staff(["support", "billing"]);
    expect(await getAdminAccess(both.id)).toMatchObject({
      creditAdjustLimit: 5000,
      creditAdjustDailyLimit: null,
    });
  });
});
