import { db } from "@/server/db/client";
import { resetDb } from "@/test-utils/db";
import { staff } from "@/test-utils/actors";
import { resetEnvForTests } from "@/server/env";
import { fakeKlecx } from "@/server/klecx/fake";
import {
  changePersonEmail,
  removePersonSignInMethod,
  sendPersonPasswordLink,
} from "@/server/services/recovery";
import { findKlecxRoute } from "@/lib/klecx/routes";
import { OVERVIEW_PANELS } from "@/components/people/overview";

/**
 * Guide Step 4.3 — account access recovery: change the email, remove a sign-in
 * method, send a set-password link (`users.security` + step-up, reason and
 * identity check), against the fake Klecx.
 */

const saved = { ...process.env };
beforeAll(() => {
  process.env.KLECX_FAKE = "true";
  resetEnvForTests();
});
afterAll(async () => {
  process.env = saved;
  resetEnvForTests();
  await db.$disconnect();
});
beforeEach(async () => {
  await resetDb();
  fakeKlecx.reset();
});

const CHECK = "Wrote from the new address; confirmed plan and last payment";

describe("Step 4.3 — routes and panel", () => {
  it("lists the three Klecx routes with users.security", () => {
    expect(findKlecxRoute("POST", "/api/v1/admin/users/u1/change-email")?.permission).toBe("users.security");
    expect(findKlecxRoute("POST", "/api/v1/admin/users/u1/send-password-link")?.permission).toBe("users.security");
    expect(findKlecxRoute("DELETE", "/api/v1/admin/users/u1/sign-in-methods/google")?.permission).toBe("users.security");
  });

  it("the Recovery panel is shown only with users.security", () => {
    expect(OVERVIEW_PANELS.find((p) => p.key === "recovery")?.anyOf).toEqual(["users.security"]);
  });
});

describe("Step 4.3 — permission and step-up", () => {
  it("refuses an admin without users.security, audited, before calling Klecx", async () => {
    const id = fakeKlecx.addUser();
    const { actor } = await staff(["billing"]);
    for (const call of [
      () => changePersonEmail(actor, id, { newEmail: "n@example.com", identityCheck: CHECK, reason: "ticket 12" }),
      () => sendPersonPasswordLink(actor, id, { reason: "ticket 12" }),
      () => removePersonSignInMethod(actor, id, { provider: "credential", identityCheck: CHECK, reason: "ticket 12" }),
    ])
      await expect(call()).rejects.toMatchObject({ code: "forbidden" });
    expect(await db.adminAuditLog.count({ where: { adminId: actor.id, result: "refused", permission: "users.security" } })).toBe(3);
    expect(fakeKlecx.requests).toHaveLength(0);
  });

  it("asks for step-up on every action", async () => {
    const id = fakeKlecx.addUser();
    const { actor } = await staff(["support"], { stepUp: false });
    await expect(
      changePersonEmail(actor, id, { newEmail: "n@example.com", identityCheck: CHECK, reason: "ticket 12" })
    ).rejects.toMatchObject({ code: "step_up_required" });
    await expect(sendPersonPasswordLink(actor, id, { reason: "ticket 12" })).rejects.toMatchObject({
      code: "step_up_required",
    });
    await expect(
      removePersonSignInMethod(actor, id, { provider: "credential", identityCheck: CHECK, reason: "ticket 12" })
    ).rejects.toMatchObject({ code: "step_up_required" });
    expect(fakeKlecx.requests).toHaveLength(0);
  });

  it("needs a reason, an identity check and a valid email", async () => {
    const id = fakeKlecx.addUser();
    const { actor } = await staff(["support"]);
    await expect(
      changePersonEmail(actor, id, { newEmail: "not-an-email", identityCheck: CHECK, reason: "ticket 12" })
    ).rejects.toMatchObject({ code: "invalid" });
    await expect(
      changePersonEmail(actor, id, { newEmail: "n@example.com", identityCheck: "short", reason: "ticket 12" })
    ).rejects.toMatchObject({ code: "invalid" });
    await expect(sendPersonPasswordLink(actor, id, { reason: " " })).rejects.toMatchObject({ code: "invalid" });
    await expect(
      removePersonSignInMethod(actor, id, { provider: "twitter", identityCheck: CHECK, reason: "ticket 12" })
    ).rejects.toMatchObject({ code: "invalid" });
    expect(fakeKlecx.requests).toHaveLength(0);
  });
});

describe("Step 4.3 — actions", () => {
  it("changes the email: Klecx gets the body, the reason and an idempotency key; both apps audit it", async () => {
    const id = fakeKlecx.addUser({ detail: { account: { emailVerified: false, role: "USER", lastSignInAt: null, activeSessions: 2 } } });
    const { actor } = await staff(["support"]);
    const res = await changePersonEmail(actor, id, {
      newEmail: " New.Address@Example.org ",
      identityCheck: CHECK,
      reason: "ticket 12: lost inbox",
      idempotencyKey: "idem-email-1",
    });
    expect(res).toEqual({ ok: true, revokedSessions: 2 });

    const req = fakeKlecx.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe(`/api/v1/admin/users/${id}/change-email`);
    expect(req.idempotencyKey).toBe("idem-email-1");
    expect(req.claims).toMatchObject({ reason: "ticket 12: lost inbox", perms: expect.arrayContaining(["users.security"]) });

    const row = await db.adminAuditLog.findFirstOrThrow({ where: { adminId: actor.id, action: "user.email_changed" } });
    expect(row).toMatchObject({ result: "ok", targetType: "user", targetId: id, permission: "users.security", reason: "ticket 12: lost inbox" });
    expect(JSON.stringify(row.metadata)).not.toContain("@");
  });

  it("a Klecx refusal (address in use) is audited as refused and reaches the form", async () => {
    const id = fakeKlecx.addUser();
    const other = fakeKlecx.addUser();
    const { actor } = await staff(["support"]);
    await expect(
      changePersonEmail(actor, id, { newEmail: `${other}@example.com`, identityCheck: CHECK, reason: "ticket 12" })
    ).rejects.toMatchObject({ code: "email_in_use", status: 409 });
    const row = await db.adminAuditLog.findFirstOrThrow({ where: { adminId: actor.id, action: "user.email_changed" } });
    expect(row.result).toBe("refused");
  });

  it("removes a sign-in method (DELETE with a body); the last one only with a set-password link", async () => {
    const id = fakeKlecx.addUser({ detail: { signInMethods: ["google"] } });
    const { actor } = await staff(["support"]);
    await expect(
      removePersonSignInMethod(actor, id, { provider: "google", identityCheck: CHECK, reason: "lost Google account" })
    ).rejects.toMatchObject({ code: "last_sign_in_method" });

    const res = await removePersonSignInMethod(actor, id, {
      provider: "google",
      identityCheck: CHECK,
      sendPasswordLink: true,
      reason: "lost Google account",
    });
    expect(res).toMatchObject({ ok: true, provider: "google", passwordLinkSent: true });
    const req = fakeKlecx.requests.at(-1)!;
    expect([req.method, req.path, req.status]).toEqual(["DELETE", `/api/v1/admin/users/${id}/sign-in-methods/google`, 200]);
    expect(
      await db.adminAuditLog.count({ where: { adminId: actor.id, action: "user.sign_in_method_removed", result: "ok" } })
    ).toBe(1);
  });

  it("sends a set-password link", async () => {
    const id = fakeKlecx.addUser({ detail: { signInMethods: ["github"] } });
    const { actor } = await staff(["support"]);
    const res = await sendPersonPasswordLink(actor, id, { reason: "can't sign in with GitHub" });
    expect(res).toMatchObject({ ok: true, hadPassword: false });
    expect(fakeKlecx.requests.at(-1)!.path).toBe(`/api/v1/admin/users/${id}/send-password-link`);
    expect(
      await db.adminAuditLog.count({ where: { adminId: actor.id, action: "user.password_link_sent", result: "ok" } })
    ).toBe(1);
  });
});
