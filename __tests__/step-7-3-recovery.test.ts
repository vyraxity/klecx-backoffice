import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import { db } from "@/server/db/client";
import { resetDb } from "@/test-utils/db";
import { signedInStaff, staff } from "@/test-utils/actors";
import { resetMemoryLimits } from "@/server/rate-limit";
import { testOutbox } from "@/server/email/send";
import { resetAdminTwoFactor } from "@/server/services/admins";
import { signInWithPassword } from "@/server/auth/flows";
import { CookieJar } from "@/test-utils/auth";

const run = promisify(execFile);
const PASSWORD = "a-long-staff-password-42";

beforeEach(async () => {
  await resetDb();
  resetMemoryLimits();
  testOutbox.length = 0;
});

afterAll(async () => {
  await db.$disconnect();
});

async function script(args: string[]) {
  try {
    const { stdout } = await run("node", [path.join("scripts", "reset-two-factor.mjs"), ...args], {
      env: { ...process.env },
    });
    return { code: 0, out: stdout };
  } catch (err) {
    const e = err as { code: number; stdout: string; stderr: string };
    return { code: e.code, out: e.stdout + e.stderr };
  }
}

async function expectReset(adminId: string) {
  expect(await db.admin.findUniqueOrThrow({ where: { id: adminId } })).toMatchObject({
    twoFactorEnabled: false,
    status: "ACTIVE",
  });
  expect(await db.twoFactor.count({ where: { userId: adminId } })).toBe(0);
  expect(await db.session.count({ where: { userId: adminId } })).toBe(0);
  expect(
    await db.verification.count({ where: { value: adminId, identifier: { startsWith: "trust-device-" } } })
  ).toBe(0);
}

describe("Reset two-factor (Admins screen)", () => {
  it("an Admin resets a Support member's two-factor: next sign-in goes to the setup page", async () => {
    const { actor } = await staff(["admin"]);
    const { admin: target, jar } = await signedInStaff("lost.phone@example.com", ["support"]);
    expect(jar.headers().get("cookie")).toBeTruthy();
    await db.verification.create({
      data: {
        id: "trust-1",
        identifier: "trust-device-abc",
        value: target.id,
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });
    testOutbox.length = 0;

    const res = await resetAdminTwoFactor(actor, target.id, "Lost phone, checked by call");
    expect(res.sessionsEnded).toBeGreaterThan(0);
    await expectReset(target.id);

    const row = await db.adminAuditLog.findFirstOrThrow({ where: { action: "admin.two_factor_reset" } });
    expect(row).toMatchObject({
      adminId: actor.id,
      targetType: "admin",
      targetId: target.id,
      reason: "Lost phone, checked by call",
      result: "ok",
      permission: "admins.manage",
    });
    expect(testOutbox).toHaveLength(1);
    expect(testOutbox[0]).toMatchObject({
      to: "lost.phone@example.com",
      subject: "Your Klecx Backoffice two-factor was reset",
    });

    const signIn = await signInWithPassword("lost.phone@example.com", PASSWORD, new CookieJar().headers());
    expect(signIn).toMatchObject({ ok: true, next: "setup_two_factor" });
  });

  it("needs step-up, admins.manage and a reason", async () => {
    const { admin: target } = await staff(["support"]);
    const { actor: noStepUp } = await staff(["admin"], { stepUp: false });
    await expect(resetAdminTwoFactor(noStepUp, target.id, "Lost phone")).rejects.toMatchObject({
      code: "step_up_required",
    });
    const { actor: support } = await staff(["support"]);
    await expect(resetAdminTwoFactor(support, target.id, "Lost phone")).rejects.toMatchObject({
      code: "forbidden",
    });
    const { actor } = await staff(["admin"]);
    await expect(resetAdminTwoFactor(actor, target.id, "")).rejects.toMatchObject({ code: "invalid" });
    expect(await db.admin.findUniqueOrThrow({ where: { id: target.id } })).toMatchObject({
      twoFactorEnabled: true,
    });
  });

  it("never the Owner's account, never one's own", async () => {
    const { actor: owner } = await staff(["owner"]);
    const { actor: admin } = await staff(["admin"]);
    await expect(resetAdminTwoFactor(admin, owner.id, "Lost phone")).rejects.toMatchObject({
      code: "owner_protected",
    });
    await expect(resetAdminTwoFactor(owner, owner.id, "Lost phone")).rejects.toMatchObject({
      code: "not_on_self",
    });
    expect(
      await db.adminAuditLog.count({ where: { action: "admin.two_factor_reset", result: "refused" } })
    ).toBe(2);
  });

  it("refuses an account without two-factor or not active", async () => {
    const { actor } = await staff(["owner"]);
    const { admin: target } = await staff(["support"]);
    await resetAdminTwoFactor(actor, target.id, "Lost phone");
    await expect(resetAdminTwoFactor(actor, target.id, "Again")).rejects.toMatchObject({ code: "conflict" });
    const { admin: disabled } = await staff(["support"]);
    await db.admin.update({ where: { id: disabled.id }, data: { status: "DISABLED" } });
    await expect(resetAdminTwoFactor(actor, disabled.id, "Lost phone")).rejects.toMatchObject({
      code: "conflict",
    });
  });
});

describe("scripts/reset-two-factor.mjs (the Owner locked out)", () => {
  it("dry run by default, then resets the Owner with --apply and audits it as the script", async () => {
    const { admin: owner } = await staff(["owner"], { email: "owner@example.com" }); // one session

    const dry = await script(["--email", "Owner@Example.com", "--reason", "Lost phone, checked by call"]);
    expect(dry.code).toBe(0);
    expect(dry.out).toContain("Would reset the two-factor of owner@example.com (the Owner)");
    expect(await db.admin.findUniqueOrThrow({ where: { id: owner.id } })).toMatchObject({
      twoFactorEnabled: true,
    });

    const applied = await script([
      "--email",
      "owner@example.com",
      "--reason",
      "Lost phone, checked by call",
      "--apply",
    ]);
    expect(applied.code).toBe(0);
    expect(applied.out).toContain("1 session(s) ended");
    await expectReset(owner.id);
    // The Owner stays the Owner.
    expect(await db.adminRole.count({ where: { adminId: owner.id, roleId: "owner" } })).toBe(1);
    const row = await db.adminAuditLog.findFirstOrThrow({ where: { action: "admin.two_factor_reset" } });
    expect(row).toMatchObject({
      adminId: null,
      targetId: owner.id,
      reason: "Lost phone, checked by call",
      result: "ok",
      metadata: { by: "script", sessionsEnded: 1 },
    });
    expect(row.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it("refuses without a reason, an unknown email, or an account without two-factor", async () => {
    expect((await script(["--email", "x@example.com"])).code).not.toBe(0);
    const unknown = await script(["--email", "nobody@example.com", "--reason", "Lost phone", "--apply"]);
    expect(unknown.code).not.toBe(0);
    expect(unknown.out).toContain("No staff account");
    const { admin } = await staff(["support"], { email: "s@example.com" });
    await db.admin.update({ where: { id: admin.id }, data: { twoFactorEnabled: false } });
    const none = await script(["--email", "s@example.com", "--reason", "Lost phone", "--apply"]);
    expect(none.code).not.toBe(0);
    expect(none.out).toContain("no two-factor");
    expect(await db.adminAuditLog.count()).toBe(0);
  });
});

async function recover(args: string[]) {
  try {
    const { stdout } = await run("node", [path.join("scripts", "recover-ownership.mjs"), ...args], {
      env: { ...process.env },
    });
    return { code: 0, out: stdout };
  } catch (err) {
    const e = err as { code: number; stdout: string; stderr: string };
    return { code: e.code, out: e.stdout + e.stderr };
  }
}

describe("scripts/recover-ownership.mjs (the Owner permanently unreachable)", () => {
  it("dry run by default; --apply moves the Owner role to an Admin like an accepted transfer", async () => {
    const { admin: owner } = await staff(["owner"], { email: "gone@example.com" });
    const { admin: next } = await staff(["admin"], { email: "next@example.com" });
    await db.ownershipTransfer.create({
      data: { fromId: owner.id, toId: next.id, expiresAt: new Date(Date.now() + 3_600_000) },
    });

    const dry = await recover(["--to", "next@example.com", "--reason", "Owner left; board decision"]);
    expect(dry.code).toBe(0);
    expect(dry.out).toContain("from gone@example.com");
    expect(await db.adminRole.count({ where: { adminId: owner.id, roleId: "owner" } })).toBe(1);

    const applied = await recover(["--to", "Next@Example.com", "--reason", "Owner left; board decision", "--apply"]);
    expect(applied.code).toBe(0);
    const rolesOf = async (id: string) =>
      (await db.adminRole.findMany({ where: { adminId: id } })).map((r) => r.roleId).sort();
    expect(await rolesOf(next.id)).toEqual(["owner"]);
    expect(await rolesOf(owner.id)).toEqual(["admin"]);
    expect(await db.session.count({ where: { userId: owner.id } })).toBe(0);
    expect(await db.session.count({ where: { userId: next.id } })).toBe(1);
    expect(await db.ownershipTransfer.findFirstOrThrow()).toMatchObject({ status: "CANCELED" });
    expect(await db.adminAuditLog.findFirstOrThrow({ where: { action: "ownership.recovered" } })).toMatchObject({
      adminId: null,
      targetId: next.id,
      reason: "Owner left; board decision",
      metadata: { by: "script", fromId: owner.id, toId: next.id, sessionsEnded: 1, offersCancelled: 1 },
    });
  });

  it("only to an active Admin with two-factor, never without a reason", async () => {
    await staff(["owner"], { email: "owner@example.com" });
    await staff(["support"], { email: "support@example.com" });
    const { admin: noTwoFactor } = await staff(["admin"], { email: "new.admin@example.com" });
    await db.admin.update({ where: { id: noTwoFactor.id }, data: { twoFactorEnabled: false } });

    expect((await recover(["--to", "support@example.com"])).code).not.toBe(0);
    const support = await recover(["--to", "support@example.com", "--reason", "r r r", "--apply"]);
    expect(support.out).toContain("doesn't have the Admin role");
    const fresh = await recover(["--to", "new.admin@example.com", "--reason", "r r r", "--apply"]);
    expect(fresh.out).toContain("hasn't set up two-factor");
    const self = await recover(["--to", "owner@example.com", "--reason", "r r r", "--apply"]);
    expect(self.out).toContain("already the Owner");
    expect(await db.adminAuditLog.count()).toBe(0);
  });
});
