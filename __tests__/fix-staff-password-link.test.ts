import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import { db } from "@/server/db/client";
import { resetDb } from "@/test-utils/db";
import { signedInStaff, staff } from "@/test-utils/actors";
import { resetMemoryLimits } from "@/server/rate-limit";
import { testOutbox } from "@/server/email/send";
import { sendAdminPasswordLink } from "@/server/services/admins";
import { findPasswordLink, setPasswordWithLink } from "@/server/services/password-links";
import { signInWithPassword } from "@/server/auth/flows";
import { CookieJar } from "@/test-utils/auth";

const run = promisify(execFile);
const OLD = "a-long-staff-password-42";
const NEW = "another-long-staff-password-77";

beforeEach(async () => {
  await resetDb();
  resetMemoryLimits();
  testOutbox.length = 0;
});

afterAll(async () => {
  await db.$disconnect();
});

const tokenIn = (text: string) => /\/set-password\/([\w-]+)/.exec(text)![1]!;

describe("Send a new password link (Admins screen)", () => {
  it("an Admin sends a link; the person sets a new password, is signed out, and still needs their code", async () => {
    const { actor } = await staff(["admin"]);
    const { admin: target } = await signedInStaff("forgot@example.com", ["support"]);
    testOutbox.length = 0;

    const res = await sendAdminPasswordLink(actor, target.id, "Forgot password, checked by call");
    expect(res.emailSent).toBe(true);
    expect(testOutbox).toHaveLength(1);
    expect(testOutbox[0]).toMatchObject({ to: "forgot@example.com", subject: "Set a new Klecx Backoffice password" });
    const token = tokenIn(testOutbox[0]!.text);
    // Only the hash is stored.
    expect(await db.verification.count({ where: { identifier: { contains: token } } })).toBe(0);
    expect(await findPasswordLink(token)).toMatchObject({ adminId: target.id, email: "forgot@example.com" });
    expect(
      await db.adminAuditLog.findFirstOrThrow({ where: { action: "admin.password_link_sent" } })
    ).toMatchObject({ adminId: actor.id, targetId: target.id, reason: "Forgot password, checked by call", result: "ok" });

    await setPasswordWithLink({ token, password: NEW });
    expect(await db.session.count({ where: { userId: target.id } })).toBe(0);
    expect(
      await db.adminAuditLog.findFirstOrThrow({ where: { action: "admin.password_set_by_link" } })
    ).toMatchObject({ adminId: target.id, targetId: target.id, result: "ok" });
    expect(testOutbox.at(-1)).toMatchObject({ subject: "Your Klecx Backoffice password was changed" });

    // Used once.
    expect(await findPasswordLink(token)).toBeNull();
    await expect(setPasswordWithLink({ token, password: NEW })).rejects.toMatchObject({ code: "invalid_password_link" });

    const jar = () => new CookieJar().headers();
    expect(await signInWithPassword("forgot@example.com", OLD, jar())).toMatchObject({ ok: false });
    expect(await signInWithPassword("forgot@example.com", NEW, jar())).toMatchObject({ ok: true, next: "two_factor" });
  });

  it("a new link replaces the earlier one; an expired link doesn't work", async () => {
    const { actor } = await staff(["owner"]);
    const { admin: target } = await staff(["support"]);
    await sendAdminPasswordLink(actor, target.id, "first");
    await sendAdminPasswordLink(actor, target.id, "second");
    const first = tokenIn(testOutbox[0]!.text);
    const second = tokenIn(testOutbox[1]!.text);
    expect(await findPasswordLink(first)).toBeNull();
    expect(await findPasswordLink(second)).not.toBeNull();
    await db.verification.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await findPasswordLink(second)).toBeNull();
  });

  it("refuses short and breached-length passwords before using the link", async () => {
    const { actor } = await staff(["owner"]);
    const { admin: target } = await staff(["support"]);
    await sendAdminPasswordLink(actor, target.id, "Forgot");
    const token = tokenIn(testOutbox[0]!.text);
    await expect(setPasswordWithLink({ token, password: "short" })).rejects.toMatchObject({ code: "password_too_short" });
    expect(await findPasswordLink(token)).not.toBeNull();
  });

  it("needs step-up and admins.manage; never the Owner, never oneself, never a disabled account", async () => {
    const { actor: owner } = await staff(["owner"]);
    const { admin: target } = await staff(["support"]);
    const { actor: noStepUp } = await staff(["admin"], { stepUp: false });
    await expect(sendAdminPasswordLink(noStepUp, target.id, "r")).rejects.toMatchObject({ code: "step_up_required" });
    const { actor: support } = await staff(["support"]);
    await expect(sendAdminPasswordLink(support, target.id, "r")).rejects.toMatchObject({ code: "forbidden" });
    const { actor: admin } = await staff(["admin"]);
    await expect(sendAdminPasswordLink(admin, owner.id, "r")).rejects.toMatchObject({ code: "owner_protected" });
    await expect(sendAdminPasswordLink(admin, admin.id, "r")).rejects.toMatchObject({ code: "not_on_self" });
    await db.admin.update({ where: { id: target.id }, data: { status: "DISABLED" } });
    await expect(sendAdminPasswordLink(admin, target.id, "r")).rejects.toMatchObject({ code: "conflict" });
    expect(testOutbox).toHaveLength(0);
  });

  it("5 links an hour per person", async () => {
    const { actor } = await staff(["owner"]);
    const { admin: target } = await staff(["support"]);
    for (let i = 0; i < 5; i++) await sendAdminPasswordLink(actor, target.id, "Forgot");
    await expect(sendAdminPasswordLink(actor, target.id, "Forgot")).rejects.toMatchObject({ code: "conflict" });
  });
});

describe("scripts/password-link.mjs (the Owner forgot their password)", () => {
  async function script(args: string[]) {
    try {
      const { stdout } = await run("node", [path.join("scripts", "password-link.mjs"), ...args], {
        env: { ...process.env, APP_URL: "https://backoffice.example.com" },
      });
      return { code: 0, out: stdout };
    } catch (err) {
      const e = err as { code: number; stdout: string; stderr: string };
      return { code: e.code, out: e.stdout + e.stderr };
    }
  }

  it("prints a link the app accepts, and audits it as the script", async () => {
    const { admin: owner } = await staff(["owner"], { email: "owner@example.com" });
    const res = await script(["--email", "Owner@Example.com", "--reason", "Forgot password, checked by call"]);
    expect(res.code).toBe(0);
    expect(res.out).toContain("https://backoffice.example.com/set-password/");
    const token = tokenIn(res.out);
    expect(await findPasswordLink(token)).toMatchObject({ adminId: owner.id });
    expect(
      await db.adminAuditLog.findFirstOrThrow({ where: { action: "admin.password_link_sent" } })
    ).toMatchObject({ adminId: null, targetId: owner.id, metadata: { by: "script" } });
    await setPasswordWithLink({ token, password: NEW });
    expect(await findPasswordLink(token)).toBeNull();
  });

  it("refuses without a reason or for an unknown email", async () => {
    expect((await script(["--email", "x@example.com"])).code).not.toBe(0);
    const unknown = await script(["--email", "nobody@example.com", "--reason", "Forgot"]);
    expect(unknown.code).not.toBe(0);
    expect(unknown.out).toContain("No staff account");
  });
});
