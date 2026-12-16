/**
 * "Remember this device for 7 days" at the two-factor step (owner, 2026-12-16;
 * `server/auth/device-trust.ts`): the code is skipped on that device for 7 days
 * from when it was entered, never extended by use; the password is always asked;
 * another admin, a forged cookie or "sign out everywhere" brings the code back.
 */
import { db } from "@/server/db/client";
import { resetDb } from "@/test-utils/db";
import { CookieJar, totpFromUri } from "@/test-utils/auth";
import { acceptInvitation, createInvitation } from "@/server/services/invitations";
import {
  confirmTwoFactorSetup,
  signInWithPassword,
  startTwoFactorSetup,
  verifySignInCode,
} from "@/server/auth/flows";
import { endAllSessions, getAdminSession } from "@/server/auth/session";
import {
  rememberedDeviceCookie,
  rememberedDeviceCookieName,
  rememberedUntil,
  withoutTrustDeviceCookie,
} from "@/server/auth/device-trust";
import { REMEMBER_DEVICE_SECONDS } from "@/lib/auth/policy";
import { testOutbox } from "@/server/email/send";
import { resetMemoryLimits } from "@/server/rate-limit";

const PASSWORD = "a-long-staff-password-42";
const DAY = 24 * 60 * 60 * 1000;

/** An ACTIVE admin with two-factor on; returns their TOTP URI and backup codes. */
async function adminWithTwoFactor(email: string, roleKeys: string[] = []) {
  const { link } = await createInvitation({ email, roleKeys, invitedById: null });
  await acceptInvitation({ token: link.split("/invitation/")[1]!, name: "Ada", password: PASSWORD });
  const jar = new CookieJar();
  const first = await signInWithPassword(email, PASSWORD, jar.headers());
  jar.absorb(first.ok ? first.setCookie : null);
  const setup = await startTwoFactorSetup(PASSWORD, jar.headers());
  if (!setup.ok) throw new Error(setup.error);
  const confirmed = await confirmTwoFactorSetup(await totpFromUri(setup.totpUri), jar.headers());
  if (!confirmed.ok) throw new Error(confirmed.error);
  const admin = await db.admin.findUniqueOrThrow({ where: { email } });
  return { id: admin.id, email, totpUri: setup.totpUri, backupCodes: setup.backupCodes };
}

/** Password, then the code (optionally remembering the device), in one browser. */
async function signInWithCode(
  jar: CookieJar,
  a: { email: string; totpUri: string },
  rememberDevice: boolean
) {
  const pw = await signInWithPassword(a.email, PASSWORD, jar.headers());
  expect(pw).toMatchObject({ ok: true, next: "two_factor" });
  jar.absorb(pw.ok ? pw.setCookie : null);
  const code = await verifySignInCode("totp", await totpFromUri(a.totpUri), jar.headers(), { rememberDevice });
  if (!code.ok) throw new Error(code.error);
  jar.absorb(code.setCookie);
  return code;
}

/** A new session in the same browser: sign-out leaves the device cookies in place. */
function signedOut(jar: CookieJar): CookieJar {
  const next = new CookieJar();
  for (const name of jar.names()) {
    if (name.includes("session_token") || name.includes("session_data")) continue;
    const value = jar.headers().get("cookie")!.split("; ").find((c) => c.startsWith(`${name}=`))!;
    next.absorb(value);
  }
  return next;
}

const trustRows = (adminId: string) =>
  db.verification.count({ where: { value: adminId, identifier: { startsWith: "trust-device-" } } });

beforeEach(async () => {
  await resetDb();
  resetMemoryLimits();
  testOutbox.length = 0;
});

afterAll(async () => {
  await db.$disconnect();
});

describe("remember this device for 7 days", () => {
  it("without the box ticked, the next sign-in asks for the code", async () => {
    const a = await adminWithTwoFactor("owner@example.com", ["owner"]);
    const jar = new CookieJar();
    const res = await signInWithCode(jar, a, false);
    expect(res.rememberCookie).toBeNull();
    expect(jar.names()).not.toContain(rememberedDeviceCookieName());
    expect(await trustRows(a.id)).toBe(0);
    expect(await signInWithPassword(a.email, PASSWORD, signedOut(jar).headers())).toMatchObject({
      ok: true,
      next: "two_factor",
    });
  });

  it("ticked: the next sign-in on this device needs only the password, and still sends the alert", async () => {
    const a = await adminWithTwoFactor("owner@example.com", ["owner"]);
    const jar = new CookieJar();
    const res = await signInWithCode(jar, a, true);
    expect(res.rememberCookie).toMatchObject({
      name: rememberedDeviceCookieName(),
      options: { httpOnly: true, sameSite: "lax", maxAge: REMEMBER_DEVICE_SECONDS },
    });
    expect(await trustRows(a.id)).toBe(1);

    const again = signedOut(jar);
    testOutbox.length = 0;
    const pw = await signInWithPassword(a.email, PASSWORD, again.headers());
    expect(pw).toMatchObject({ ok: true, next: "signed_in" });
    again.absorb(pw.ok ? pw.setCookie : null);
    expect(await getAdminSession(again.headers())).toMatchObject({ state: "ok", admin: { email: a.email } });
    expect(testOutbox).toHaveLength(1);
    expect(testOutbox[0]).toMatchObject({ to: a.email, subject: "New sign-in to Klecx Backoffice" });

    // The password is still checked.
    expect(await signInWithPassword(a.email, "not-the-password-1", signedOut(again).headers())).toEqual({
      ok: false,
      error: "invalid_credentials",
    });
  });

  it("works with a backup code too", async () => {
    const a = await adminWithTwoFactor("owner@example.com", ["owner"]);
    const jar = new CookieJar();
    const pw = await signInWithPassword(a.email, PASSWORD, jar.headers());
    jar.absorb(pw.ok ? pw.setCookie : null);
    const code = await verifySignInCode("backup", a.backupCodes[0]!, jar.headers(), { rememberDevice: true });
    expect(code.ok).toBe(true);
    jar.absorb(code.ok ? code.setCookie : null);
    expect(await signInWithPassword(a.email, PASSWORD, signedOut(jar).headers())).toMatchObject({
      next: "signed_in",
    });
  });

  it("the 7 days run from the code and aren't extended by use", async () => {
    const a = await adminWithTwoFactor("owner@example.com", ["owner"]);
    const jar = new CookieJar();
    await signInWithCode(jar, a, true);
    // Better Auth renews its own trust at this sign-in…
    const used = signedOut(jar);
    const pw = await signInWithPassword(a.email, PASSWORD, used.headers());
    expect(pw).toMatchObject({ next: "signed_in" });
    used.absorb(pw.ok ? pw.setCookie : null);

    // …but our window was set when the code was entered: once it has passed
    // (here: a cookie issued 7 days and a minute ago), the code is asked again.
    const old = rememberedDeviceCookie(a.id, Date.now() - REMEMBER_DEVICE_SECONDS * 1000 - 60_000);
    const later = signedOut(used);
    later.absorb(`${old.name}=${old.value}`);
    expect(await signInWithPassword(a.email, PASSWORD, later.headers())).toMatchObject({ next: "two_factor" });
  });

  it("another admin on the same browser is still asked for the code", async () => {
    const a = await adminWithTwoFactor("owner@example.com", ["owner"]);
    const b = await adminWithTwoFactor("second@example.com");
    const jar = new CookieJar();
    await signInWithCode(jar, a, true);
    expect(await signInWithPassword(b.email, PASSWORD, signedOut(jar).headers())).toMatchObject({
      next: "two_factor",
    });
  });

  it("a forged or stretched cookie is ignored", async () => {
    const a = await adminWithTwoFactor("owner@example.com", ["owner"]);
    const jar = new CookieJar();
    await signInWithCode(jar, a, true);
    const real = rememberedDeviceCookie(a.id);
    const [id, until, mac] = real.value.split(".");
    const farFuture = Date.now() + 365 * DAY;
    for (const value of [`${id}.${farFuture}.${mac}`, `${id}.${until}.${mac}x`, "garbage"]) {
      const h = new Headers({ cookie: `${real.name}=${value}` });
      expect(rememberedUntil(h, a.id)).toBeNull();
      const forged = signedOut(jar);
      forged.absorb(`${real.name}=${value}`);
      expect(await signInWithPassword(a.email, PASSWORD, forged.headers())).toMatchObject({ next: "two_factor" });
    }
    expect(rememberedUntil(new Headers({ cookie: `${real.name}=${real.value}` }), a.id)!.getTime()).toBeGreaterThan(
      Date.now() + 6 * DAY
    );
  });

  it("sign out everywhere forgets remembered devices", async () => {
    const a = await adminWithTwoFactor("owner@example.com", ["owner"]);
    const jar = new CookieJar();
    await signInWithCode(jar, a, true);
    expect(await trustRows(a.id)).toBe(1);
    await endAllSessions(a.id);
    expect(await trustRows(a.id)).toBe(0);
    expect(await signInWithPassword(a.email, PASSWORD, signedOut(jar).headers())).toMatchObject({
      next: "two_factor",
    });
  });

  it("only Better Auth's trusted-device cookie is hidden from a sign-in outside the window", () => {
    const h = new Headers({
      cookie: "klecx-backoffice.trust_device=abc; __Secure-klecx-backoffice.trust_device=def; other=1",
    });
    expect(withoutTrustDeviceCookie(h).get("cookie")).toBe("other=1");
  });
});
