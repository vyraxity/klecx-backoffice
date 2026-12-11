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
} from "@/server/auth/flows";
import {
  AdminAuthError,
  getAdminSession,
  requireAdminForApi,
} from "@/server/auth/session";
import { disableAdmin } from "@/server/services/admins";
import { staff } from "@/test-utils/actors";
import { resetMemoryLimits } from "@/server/rate-limit";
import {
  SESSION_IDLE_SECONDS,
  SESSION_MAX_AGE_SECONDS,
} from "@/lib/auth/policy";
import {
  isPasswordPwned,
  shouldRefusePassword,
} from "@/server/auth/pwned-passwords";

const PASSWORD = "a-long-staff-password-42";

/** An active admin with two-factor on, signed in: returns its cookie jar. */
async function signedInAdmin(email = "a@example.com") {
  const { link } = await createInvitation({
    email,
    roleKeys: [],
    invitedById: null,
  });
  await acceptInvitation({
    token: link.split("/invitation/")[1]!,
    name: "A",
    password: PASSWORD,
  });
  const jar = new CookieJar();
  const res = await signInWithPassword(email, PASSWORD, jar.headers());
  jar.absorb(res.ok ? res.setCookie : null);
  const setup = await startTwoFactorSetup(PASSWORD, jar.headers());
  if (!setup.ok) throw new Error(setup.error);
  const confirmed = await confirmTwoFactorSetup(
    await totpFromUri(setup.totpUri),
    jar.headers()
  );
  jar.absorb(confirmed.ok ? confirmed.setCookie : null);
  const admin = await db.admin.findUniqueOrThrow({ where: { email } });
  return { jar, admin };
}

beforeEach(async () => {
  await resetDb();
  resetMemoryLimits();
});

afterAll(async () => {
  await db.$disconnect();
});

describe("session rules", () => {
  it("a disabled admin is signed out at once, everywhere", async () => {
    const { jar, admin } = await signedInAdmin();
    const other = new CookieJar();
    // A second, password-only session.
    await db.admin.update({
      where: { id: admin.id },
      data: { twoFactorEnabled: false },
    });
    const res = await signInWithPassword(
      admin.email,
      PASSWORD,
      other.headers()
    );
    other.absorb(res.ok ? res.setCookie : null);
    await db.admin.update({
      where: { id: admin.id },
      data: { twoFactorEnabled: true },
    });
    expect(await db.session.count({ where: { userId: admin.id } })).toBe(2);

    const { actor } = await staff(["owner"]);
    await disableAdmin(actor, admin.id, "Left the company");
    expect(await db.session.count({ where: { userId: admin.id } })).toBe(0);
    expect(await getAdminSession(jar.headers())).toMatchObject({
      state: "signed_out",
    });
    // And can't sign in again.
    expect(
      await signInWithPassword(admin.email, PASSWORD, new Headers())
    ).toEqual({
      ok: false,
      error: "invalid_credentials",
    });
  });

  it("a session whose admin was disabled behind its back is refused and ended", async () => {
    const { jar, admin } = await signedInAdmin();
    await db.admin.update({
      where: { id: admin.id },
      data: { status: "DISABLED" },
    });
    expect(await getAdminSession(jar.headers())).toEqual({
      state: "signed_out",
      reason: "disabled",
    });
    expect(await db.session.count()).toBe(0);
  });

  it("ends a session 8 hours after sign-in, however active", async () => {
    const { jar } = await signedInAdmin();
    await db.session.updateMany({
      data: {
        createdAt: new Date(Date.now() - SESSION_MAX_AGE_SECONDS * 1000 - 1000),
        expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      },
    });
    expect(await getAdminSession(jar.headers())).toEqual({
      state: "signed_out",
      reason: "expired",
    });
    expect(await db.session.count()).toBe(0);
  });

  it("lasts 30 minutes without activity", async () => {
    const { jar } = await signedInAdmin();
    const session = await db.session.findFirstOrThrow();
    const ttl = (session.expiresAt.getTime() - Date.now()) / 1000;
    expect(ttl).toBeGreaterThan(SESSION_IDLE_SECONDS - 60);
    expect(ttl).toBeLessThanOrEqual(SESSION_IDLE_SECONDS);
    await db.session.updateMany({
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect(await getAdminSession(jar.headers())).toEqual({
      state: "signed_out",
    });
  });

  it("pushes the idle deadline back when the admin is active", async () => {
    const { jar } = await signedInAdmin();
    // As if the last refresh was 6 minutes ago (refreshes happen every 5).
    const old = new Date(Date.now() + (SESSION_IDLE_SECONDS - 6 * 60) * 1000);
    await db.session.updateMany({ data: { expiresAt: old } });
    expect(await getAdminSession(jar.headers())).toMatchObject({ state: "ok" });
    const after = await db.session.findFirstOrThrow();
    expect(after.expiresAt.getTime()).toBeGreaterThan(
      old.getTime() + 5 * 60 * 1000
    );
  });

  it("the API check refuses signed-out callers and accounts without two-factor", async () => {
    await expect(requireAdminForApi(new Headers())).rejects.toMatchObject({
      status: 401,
      code: "signed_out",
    });
    const { link } = await createInvitation({
      email: "b@example.com",
      roleKeys: [],
      invitedById: null,
    });
    await acceptInvitation({
      token: link.split("/invitation/")[1]!,
      name: "B",
      password: PASSWORD,
    });
    const jar = new CookieJar();
    const res = await signInWithPassword(
      "b@example.com",
      PASSWORD,
      jar.headers()
    );
    jar.absorb(res.ok ? res.setCookie : null);
    await expect(requireAdminForApi(jar.headers())).rejects.toBeInstanceOf(
      AdminAuthError
    );
    await expect(requireAdminForApi(jar.headers())).rejects.toMatchObject({
      status: 403,
    });
  });
});

describe("breached-password check", () => {
  const range = (body: string) =>
    (async () =>
      new Response(body, { status: 200 })) as unknown as typeof fetch;

  it("finds a password in the range answer (k-anonymity: only 5 hash characters sent)", async () => {
    let asked = "";
    const fetchImpl = (async (url: string) => {
      asked = url;
      // SHA-1("password") = 5BAA6 1E4C9B93F3F0682250B6CF8331B7EE68FD8
      return new Response(
        "1E4C9B93F3F0682250B6CF8331B7EE68FD8:9545824\r\n0000000000000000000000000000000000A:0",
        {
          status: 200,
        }
      );
    }) as unknown as typeof fetch;
    expect(await isPasswordPwned("password", fetchImpl)).toBe(true);
    expect(asked).toMatch(/\/range\/5BAA6$/);
    expect(
      await isPasswordPwned("a-long-staff-password-42", range("ABC:1"))
    ).toBe(false);
  });

  it("fails open and is off under Jest", async () => {
    const down = (async () => {
      throw new Error("down");
    }) as unknown as typeof fetch;
    expect(await isPasswordPwned("password", down)).toBeNull();
    expect(
      await shouldRefusePassword(
        "password",
        range("1E4C9B93F3F0682250B6CF8331B7EE68FD8:1")
      )
    ).toBe(false);
  });
});
