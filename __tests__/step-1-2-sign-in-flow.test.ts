import { db } from "@/server/db/client";
import { resetDb } from "@/test-utils/db";
import { CookieJar, totpFromUri } from "@/test-utils/auth";
import {
  acceptInvitation,
  createInvitation,
} from "@/server/services/invitations";
import {
  confirmTwoFactorSetup,
  signInWithPassword,
  startTwoFactorSetup,
  verifySignInCode,
} from "@/server/auth/flows";
import { getAdminSession } from "@/server/auth/session";
import { testOutbox } from "@/server/email/send";
import { resetMemoryLimits } from "@/server/rate-limit";

const PASSWORD = "a-long-staff-password-42";

async function invitedAndAccepted(email = "owner@example.com") {
  const { link } = await createInvitation({
    email,
    roleKeys: ["owner"],
    invitedById: null,
  });
  const token = link.split("/invitation/")[1]!;
  await acceptInvitation({ token, name: "Ada", password: PASSWORD });
  return email;
}

beforeEach(async () => {
  await resetDb();
  resetMemoryLimits();
  testOutbox.length = 0;
});

afterAll(async () => {
  await db.$disconnect();
});

describe("sign-in with mandatory two-factor", () => {
  it("first sign-in reaches only two-factor setup; after setup, sign-in needs the code", async () => {
    const email = await invitedAndAccepted();
    const jar = new CookieJar();

    // Password only: a session, but one that only the setup page accepts.
    const first = await signInWithPassword(email, PASSWORD, jar.headers());
    expect(first).toMatchObject({ ok: true, next: "setup_two_factor" });
    jar.absorb(first.ok ? first.setCookie : null);
    expect(jar.names().some((n) => n.includes("klecx-backoffice"))).toBe(true);
    expect(await getAdminSession(jar.headers())).toMatchObject({
      state: "needs_two_factor",
    });
    // No alert for a session that can only set up two-factor.
    expect(testOutbox).toHaveLength(0);

    // Setup: wrong password refused, then QR/key + backup codes, then the first code.
    expect(
      await startTwoFactorSetup("wrong-password-123", jar.headers())
    ).toMatchObject({
      ok: false,
      error: "invalid_password",
    });
    const setup = await startTwoFactorSetup(PASSWORD, jar.headers());
    if (!setup.ok) throw new Error(setup.error);
    expect(setup.totpUri).toMatch(/^otpauth:\/\/totp\//);
    expect(setup.totpUri).toContain("Klecx%20Backoffice");
    expect(setup.backupCodes).toHaveLength(10);
    expect(await confirmTwoFactorSetup("000000", jar.headers())).toMatchObject({
      ok: false,
      error: "invalid_code",
    });
    const confirmed = await confirmTwoFactorSetup(
      await totpFromUri(setup.totpUri),
      jar.headers()
    );
    expect(confirmed.ok).toBe(true);
    jar.absorb(confirmed.ok ? confirmed.setCookie : null);
    expect(await getAdminSession(jar.headers())).toMatchObject({ state: "ok" });

    // A new browser: password → challenge → code → full session + alert email.
    const jar2 = new CookieJar();
    testOutbox.length = 0;
    const second = await signInWithPassword(email, PASSWORD, jar2.headers());
    expect(second).toMatchObject({ ok: true, next: "two_factor" });
    jar2.absorb(second.ok ? second.setCookie : null);
    expect(await getAdminSession(jar2.headers())).toEqual({
      state: "signed_out",
    });
    expect(testOutbox).toHaveLength(0);

    expect(
      await verifySignInCode("totp", "123456", jar2.headers())
    ).toMatchObject({ ok: false, error: "invalid_code" });
    // A code from 2 minutes ago is out of the window.
    const stale = await verifySignInCode(
      "totp",
      await totpFromUri(setup.totpUri, -120),
      jar2.headers()
    );
    expect(stale.ok).toBe(false);
    const ok = await verifySignInCode(
      "totp",
      await totpFromUri(setup.totpUri),
      jar2.headers()
    );
    expect(ok.ok).toBe(true);
    jar2.absorb(ok.ok ? ok.setCookie : null);
    expect(await getAdminSession(jar2.headers())).toMatchObject({
      state: "ok",
      admin: { email },
    });
    expect(testOutbox).toHaveLength(1);
    expect(testOutbox[0]).toMatchObject({
      to: email,
      subject: "New sign-in to Klecx Backoffice",
    });
    expect(
      (await db.admin.findUniqueOrThrow({ where: { email } })).lastSignInAt
    ).not.toBeNull();

    // A backup code works once.
    const jar3 = new CookieJar();
    const third = await signInWithPassword(email, PASSWORD, jar3.headers());
    jar3.absorb(third.ok ? third.setCookie : null);
    expect(
      (await verifySignInCode("backup", setup.backupCodes[0]!, jar3.headers()))
        .ok
    ).toBe(true);
    const jar4 = new CookieJar();
    const fourth = await signInWithPassword(email, PASSWORD, jar4.headers());
    jar4.absorb(fourth.ok ? fourth.setCookie : null);
    expect(
      (await verifySignInCode("backup", setup.backupCodes[0]!, jar4.headers()))
        .ok
    ).toBe(false);
  });

  it("a code without the pending challenge is refused", async () => {
    await invitedAndAccepted();
    expect(
      await verifySignInCode("totp", "123456", new CookieJar().headers())
    ).toMatchObject({ ok: false });
  });

  it("gives the same answer for a wrong password and an unknown email", async () => {
    const email = await invitedAndAccepted();
    const wrong = await signInWithPassword(
      email,
      "not-the-password-1",
      new Headers()
    );
    const unknown = await signInWithPassword(
      "nobody@example.com",
      PASSWORD,
      new Headers()
    );
    expect(wrong).toEqual({ ok: false, error: "invalid_credentials" });
    expect(unknown).toEqual(wrong);
  });

  it("refuses an invited account that hasn't accepted (no password yet)", async () => {
    await createInvitation({
      email: "new@example.com",
      roleKeys: [],
      invitedById: null,
    });
    expect(
      await signInWithPassword("new@example.com", PASSWORD, new Headers())
    ).toEqual({
      ok: false,
      error: "invalid_credentials",
    });
  });

  it("limits password attempts per email", async () => {
    const email = await invitedAndAccepted();
    for (let i = 0; i < 5; i++)
      await signInWithPassword(email, "wrong-password-xx", new Headers());
    const res = await signInWithPassword(email, PASSWORD, new Headers());
    expect(res).toMatchObject({ ok: false, error: "rate_limited" });
    expect(!res.ok && res.retryAfterSeconds).toBeGreaterThan(0);
  });

  it("limits password attempts per IP", async () => {
    await invitedAndAccepted();
    for (let i = 0; i < 20; i++)
      await signInWithPassword(
        `p${i}@example.com`,
        "wrong-password-xx",
        new Headers()
      );
    expect(
      await signInWithPassword("owner@example.com", PASSWORD, new Headers())
    ).toMatchObject({
      ok: false,
      error: "rate_limited",
    });
  });
});
