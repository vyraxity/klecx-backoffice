import { db } from "@/server/db/client";
import { resetDb } from "@/test-utils/db";
import { staff } from "@/test-utils/actors";
import { endOwnSessions, getOwnAccount } from "@/server/services/account";

beforeEach(async () => {
  await resetDb();
});

afterAll(async () => {
  await db.$disconnect();
});

describe("own account service (/account)", () => {
  it("lists active sessions only and marks the current session", async () => {
    const { admin, actor } = await staff(["support"]);
    const second = await db.session.create({
      data: {
        id: "second-session",
        userId: admin.id,
        token: "tok-second",
        expiresAt: new Date(Date.now() + 30 * 60_000),
        userAgent: "Firefox on Linux",
      },
    });
    // Past the 8 h limit from sign-in, even though its idle expiry is ahead.
    await db.session.create({
      data: {
        id: "too-old-session",
        userId: admin.id,
        token: "tok-too-old",
        createdAt: new Date(Date.now() - 9 * 60 * 60_000),
        expiresAt: new Date(Date.now() + 30 * 60_000),
      },
    });
    await db.session.create({
      data: {
        id: "expired-session",
        userId: admin.id,
        token: "tok-expired",
        expiresAt: new Date(Date.now() - 60_000),
        userAgent: "Old browser",
      },
    });

    const summary = await getOwnAccount(admin.id, actor.sessionId);
    expect(summary).not.toBeNull();
    expect(summary!.roles.map((r) => r.key)).toEqual(["support"]);
    expect(summary!.sessions.map((s) => s.id)).toEqual(
      expect.arrayContaining([actor.sessionId, second.id])
    );
    expect(summary!.sessions).toHaveLength(2);
    expect(
      summary!.sessions.find((s) => s.id === actor.sessionId)?.isCurrent
    ).toBe(true);
    expect(summary!.sessions.find((s) => s.id === second.id)?.isCurrent).toBe(
      false
    );
  });

  it("endOwnSessions ends all of the caller's sessions without touching others, and writes an audit row", async () => {
    const caller = await staff(["support"]);
    const other = await staff(["billing"]);
    await db.session.create({
      data: {
        id: "caller-phone",
        userId: caller.admin.id,
        token: "tok-phone",
        expiresAt: new Date(Date.now() + 30 * 60_000),
      },
    });

    const res = await endOwnSessions(caller.actor, "Lost laptop");
    expect(res.sessionsEnded).toBe(2);

    expect(
      await db.session.count({ where: { userId: caller.admin.id } })
    ).toBe(0);
    expect(
      await db.session.count({ where: { userId: other.admin.id } })
    ).toBe(1);

    const log = await db.adminAuditLog.findFirst({
      where: {
        adminId: caller.admin.id,
        action: "admin.signed_out_everywhere",
      },
    });
    expect(log).toMatchObject({
      result: "ok",
      targetType: "admin",
      targetId: caller.admin.id,
      reason: "Lost laptop",
      metadata: { sessionsEnded: 2 },
    });
  });
});
