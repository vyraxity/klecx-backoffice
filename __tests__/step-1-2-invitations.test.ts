import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import { db } from "@/server/db/client";
import { resetDb } from "@/test-utils/db";
import {
  acceptInvitation,
  createInvitation,
  findOpenInvitation,
  hashInvitationToken,
  InvitationRefused,
  ownerExists,
} from "@/server/services/invitations";
import { signInWithPassword } from "@/server/auth/flows";
import { getAuth } from "@/server/auth/auth";
import { resetMemoryLimits } from "@/server/rate-limit";
import { resetEnvForTests } from "@/server/env";

const PASSWORD = "a-long-staff-password-42";
const run = promisify(execFile);

function tokenOf(link: string) {
  return link.split("/invitation/")[1]!;
}

async function bootstrap(email: string, env: Record<string, string> = {}) {
  try {
    const { stdout } = await run(
      "node",
      [path.join("scripts", "bootstrap-owner.mjs"), "--email", email],
      {
        env: { ...process.env, ...env },
      }
    );
    return { code: 0, out: stdout };
  } catch (err) {
    const e = err as { code: number; stderr: string; stdout: string };
    return { code: e.code, out: e.stderr + e.stdout };
  }
}

beforeEach(async () => {
  await resetDb();
  resetMemoryLimits();
});

afterEach(() => {
  delete process.env.ALLOWED_ADMIN_EMAIL_DOMAINS;
  resetEnvForTests();
});

afterAll(async () => {
  await db.$disconnect();
});

describe("invitations", () => {
  it("stores only the token's hash and activates the account once accepted", async () => {
    const { link, expiresAt } = await createInvitation({
      email: " Ada@Example.com ",
      roleKeys: ["support"],
      invitedById: null,
    });
    const token = tokenOf(link);
    expect(link).toMatch(/^http:\/\/localhost:3200\/invitation\/[\w-]{43}$/);
    expect(expiresAt.getTime() - Date.now()).toBeGreaterThan(
      47.9 * 3600 * 1000
    );
    const row = await db.adminInvitation.findFirstOrThrow();
    expect(row.tokenHash).toBe(hashInvitationToken(token));
    expect(JSON.stringify(row)).not.toContain(token);
    expect(row.email).toBe("ada@example.com");

    await acceptInvitation({ token, name: "Ada", password: PASSWORD });
    const admin = await db.admin.findUniqueOrThrow({
      where: { email: "ada@example.com" },
    });
    expect(admin).toMatchObject({
      status: "ACTIVE",
      name: "Ada",
      twoFactorEnabled: false,
    });
    const account = await db.account.findFirstOrThrow({
      where: { userId: admin.id },
    });
    expect(account.providerId).toBe("credential");
    expect(account.password).not.toContain(PASSWORD);
  });

  it("refuses a used invitation", async () => {
    const token = tokenOf(
      (
        await createInvitation({
          email: "a@example.com",
          roleKeys: [],
          invitedById: null,
        })
      ).link
    );
    await acceptInvitation({ token, name: "A", password: PASSWORD });
    await expect(
      acceptInvitation({ token, name: "B", password: PASSWORD })
    ).rejects.toThrow("invalid_invitation");
    expect(await findOpenInvitation(token)).toBeNull();
  });

  it("refuses an expired invitation", async () => {
    const token = tokenOf(
      (
        await createInvitation({
          email: "a@example.com",
          roleKeys: [],
          invitedById: null,
        })
      ).link
    );
    await db.adminInvitation.updateMany({
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect(await findOpenInvitation(token)).toBeNull();
    await expect(
      acceptInvitation({ token, name: "A", password: PASSWORD })
    ).rejects.toThrow("invalid_invitation");
  });

  it("refuses a replaced invitation and an unknown token", async () => {
    const first = tokenOf(
      (
        await createInvitation({
          email: "a@example.com",
          roleKeys: [],
          invitedById: null,
        })
      ).link
    );
    const second = tokenOf(
      (
        await createInvitation({
          email: "a@example.com",
          roleKeys: [],
          invitedById: null,
        })
      ).link
    );
    expect(await findOpenInvitation(first)).toBeNull();
    expect(await findOpenInvitation(second)).not.toBeNull();
    expect(await findOpenInvitation("not-a-token")).toBeNull();
  });

  it("can't be used twice at the same moment", async () => {
    const token = tokenOf(
      (
        await createInvitation({
          email: "a@example.com",
          roleKeys: [],
          invitedById: null,
        })
      ).link
    );
    const results = await Promise.allSettled([
      acceptInvitation({ token, name: "A", password: PASSWORD }),
      acceptInvitation({
        token,
        name: "B",
        password: "another-long-password-7",
      }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await db.account.count()).toBe(1);
  });

  it("checks the name and password", async () => {
    const token = tokenOf(
      (
        await createInvitation({
          email: "a@example.com",
          roleKeys: [],
          invitedById: null,
        })
      ).link
    );
    await expect(
      acceptInvitation({ token, name: "  ", password: PASSWORD })
    ).rejects.toThrow("name_required");
    await expect(
      acceptInvitation({ token, name: "A", password: "short-pw" })
    ).rejects.toThrow("password_too_short");
    await expect(
      acceptInvitation({ token, name: "A", password: "x".repeat(129) })
    ).rejects.toThrow("password_too_long");
    expect(await findOpenInvitation(token)).not.toBeNull();
  });

  it("refuses to invite an existing staff account", async () => {
    const token = tokenOf(
      (
        await createInvitation({
          email: "a@example.com",
          roleKeys: [],
          invitedById: null,
        })
      ).link
    );
    await acceptInvitation({ token, name: "A", password: PASSWORD });
    await expect(
      createInvitation({
        email: "a@example.com",
        roleKeys: [],
        invitedById: null,
      })
    ).rejects.toBeInstanceOf(InvitationRefused);
  });

  it("there is no sign-up: Better Auth refuses it and no auth route is exposed", async () => {
    await expect(
      getAuth().api.signUpEmail({
        body: { email: "x@example.com", password: PASSWORD, name: "X" },
      })
    ).rejects.toThrow();
    expect(await db.admin.count()).toBe(0);
    const fs = await import("node:fs");
    expect(fs.existsSync(path.join(process.cwd(), "app", "api", "auth"))).toBe(
      false
    );
  });
});

describe("ALLOWED_ADMIN_EMAIL_DOMAINS", () => {
  it("refuses other domains at invitation", async () => {
    process.env.ALLOWED_ADMIN_EMAIL_DOMAINS = "vyraxity.com, @klecx.com";
    resetEnvForTests();
    await expect(
      createInvitation({
        email: "a@gmail.com",
        roleKeys: [],
        invitedById: null,
      })
    ).rejects.toThrow("email_not_allowed");
    await expect(
      createInvitation({
        email: "a@sub.vyraxity.com",
        roleKeys: [],
        invitedById: null,
      })
    ).rejects.toThrow("email_not_allowed");
    await expect(
      createInvitation({
        email: "a@Klecx.com",
        roleKeys: [],
        invitedById: null,
      })
    ).resolves.toBeTruthy();
  });

  it("refuses other domains at sign-in (accounts created before the setting)", async () => {
    const token = tokenOf(
      (
        await createInvitation({
          email: "a@gmail.com",
          roleKeys: [],
          invitedById: null,
        })
      ).link
    );
    await acceptInvitation({ token, name: "A", password: PASSWORD });
    process.env.ALLOWED_ADMIN_EMAIL_DOMAINS = "vyraxity.com";
    resetEnvForTests();
    expect(
      await signInWithPassword("a@gmail.com", PASSWORD, new Headers())
    ).toEqual({
      ok: false,
      error: "invalid_credentials",
    });
    expect(await db.session.count()).toBe(0);
  });

  it("closes open invitations to other domains", async () => {
    const token = tokenOf(
      (
        await createInvitation({
          email: "a@gmail.com",
          roleKeys: [],
          invitedById: null,
        })
      ).link
    );
    process.env.ALLOWED_ADMIN_EMAIL_DOMAINS = "vyraxity.com";
    resetEnvForTests();
    expect(await findOpenInvitation(token)).toBeNull();
  });
});

describe("scripts/bootstrap-owner.mjs", () => {
  it("creates the Owner invitation and prints a working link", async () => {
    const res = await bootstrap("Owner@Example.com");
    expect(res.code).toBe(0);
    const link = /(http:\/\/localhost:3200\/invitation\/[\w-]+)/.exec(
      res.out
    )?.[1];
    expect(link).toBeTruthy();
    const inv = await findOpenInvitation(tokenOf(link!));
    expect(inv).toMatchObject({
      email: "owner@example.com",
      roleKeys: ["owner"],
    });
    expect(await ownerExists()).toBe(true);
    await acceptInvitation({
      token: tokenOf(link!),
      name: "Owner",
      password: PASSWORD,
    });
    expect(
      await db.admin.findUniqueOrThrow({
        where: { email: "owner@example.com" },
      })
    ).toMatchObject({
      status: "ACTIVE",
    });
  });

  it("refuses a second Owner, pending or accepted", async () => {
    const first = await bootstrap("owner@example.com");
    expect((await bootstrap("other@example.com")).out).toMatch(
      /already exists/
    );
    await acceptInvitation({
      token: tokenOf(/(http\S+)/.exec(first.out)![1]!),
      name: "Owner",
      password: PASSWORD,
    });
    const again = await bootstrap("other@example.com");
    expect(again.code).toBe(1);
    expect(again.out).toMatch(/already exists/);
    expect(await db.adminInvitation.count()).toBe(1);
  });

  it("allows a new Owner invitation once the unused one has expired", async () => {
    await bootstrap("owner@example.com");
    await db.adminInvitation.updateMany({
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect(await ownerExists()).toBe(false);
    expect((await bootstrap("owner@example.com")).code).toBe(0);
  });

  it("applies ALLOWED_ADMIN_EMAIL_DOMAINS and checks its input", async () => {
    const refused = await bootstrap("a@gmail.com", {
      ALLOWED_ADMIN_EMAIL_DOMAINS: "vyraxity.com",
    });
    expect(refused.code).toBe(1);
    expect(refused.out).toMatch(/allowed domain/);
    expect((await bootstrap("not-an-email")).code).toBe(1);
    expect(await db.adminInvitation.count()).toBe(0);
  });
});
