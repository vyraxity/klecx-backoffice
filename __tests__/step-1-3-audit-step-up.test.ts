import { db } from "@/server/db/client";
import { resetDb } from "@/test-utils/db";
import { signedInStaff, staff } from "@/test-utils/actors";
import { totpFromUri } from "@/test-utils/auth";
import { resetMemoryLimits } from "@/server/rate-limit";
import { audit, sanitizeAuditMetadata } from "@/server/audit";
import {
  auditLogCsv,
  csvCell,
  listAuditLog,
  parseAuditFilters,
  AUDIT_PAGE_SIZE,
} from "@/server/services/audit-log";
import { getAdminSession } from "@/server/auth/session";
import { hasFreshStepUp } from "@/server/authz/permissions";
import { verifyStepUp } from "@/server/authz/step-up";

beforeEach(async () => {
  await resetDb();
  resetMemoryLimits();
});

afterAll(async () => {
  await db.$disconnect();
});

describe("audit log", () => {
  it("is append-only: the database refuses updates and deletes", async () => {
    const { admin } = await staff(["owner"]);
    await audit({ adminId: admin.id, action: "test.done", result: "ok" });
    const row = await db.adminAuditLog.findFirstOrThrow();
    expect(row.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7/); // UUID v7
    await expect(
      db.adminAuditLog.update({
        where: { id: row.id },
        data: { reason: "edited" },
      })
    ).rejects.toThrow();
    await expect(
      db.adminAuditLog.delete({ where: { id: row.id } })
    ).rejects.toThrow();
    expect(await db.adminAuditLog.count()).toBe(1);
  });

  it("metadata keeps ids and numbers only", () => {
    const { clean, dropped } = sanitizeAuditMetadata({
      approvalId: "0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b",
      delta: 1200,
      ok: true,
      roleKeys: ["support", "billing"],
      email: "someone@example.com",
      note: "free text with spaces",
      nested: { a: 1 },
      mixed: ["ok", "not ok"],
    });
    expect(clean).toEqual({
      approvalId: "0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b",
      delta: 1200,
      ok: true,
      roleKeys: ["support", "billing"],
    });
    expect(dropped.sort()).toEqual(["email", "mixed", "nested", "note"]);
  });

  it("filters, pages newest first, and exports a formula-safe CSV", async () => {
    const { admin: a } = await staff(["owner"]);
    const { admin: b } = await staff(["admin"]);
    for (let i = 0; i < AUDIT_PAGE_SIZE + 5; i++) {
      await audit({
        adminId: a.id,
        action: "admin.disabled",
        targetType: "admin",
        targetId: b.id,
        result: "ok",
      });
    }
    await audit({
      adminId: b.id,
      action: "role.updated",
      targetType: "role",
      targetId: "support",
      reason: "=HYPERLINK(1)",
      result: "refused",
    });

    const first = await listAuditLog({});
    expect(first.rows[0]!.action).toBe("role.updated");
    expect(first.rows).toHaveLength(AUDIT_PAGE_SIZE);
    const second = await listAuditLog({}, first.nextCursor!);
    expect(second.rows).toHaveLength(6);
    expect(second.nextCursor).toBeNull();

    expect((await listAuditLog({ adminId: b.id })).rows).toHaveLength(1);
    expect((await listAuditLog({ action: "admin." })).rows).toHaveLength(
      AUDIT_PAGE_SIZE
    );
    expect(
      (await listAuditLog({ targetType: "role", targetId: "support" })).rows
    ).toHaveLength(1);
    const today = new Date().toISOString().slice(0, 10);
    expect(
      (await listAuditLog({ from: "2000-01-01", to: "2000-01-02" })).rows
    ).toHaveLength(0);
    expect(
      (await listAuditLog({ from: today, to: today })).rows.length
    ).toBeGreaterThan(0);

    const { csv, rows } = await auditLogCsv({ adminId: b.id });
    expect(rows).toBe(1);
    expect(csv).toContain(`"'=HYPERLINK(1)"`);
    expect(csvCell('a "quoted" value')).toBe('"a ""quoted"" value"');
  });

  it("ignores malformed filters from the URL", () => {
    expect(
      parseAuditFilters({
        adminId: "x y",
        action: "admin.",
        from: "2026-13-45",
        to: "2026-12-01",
        targetId: ["t1", "t2"],
      })
    ).toEqual({ action: "admin.", to: "2026-12-01", targetId: "t1" });
  });
});

describe("step-up", () => {
  it("a fresh authenticator code is remembered on the session for 5 minutes; wrong codes are refused and limited", async () => {
    const { jar, admin, totpUri } = await signedInStaff("owner@example.com", [
      "owner",
    ]);
    const session = await getAdminSession(jar.headers());
    if (session.state !== "ok") throw new Error("not signed in");
    const sessionId = session.admin.sessionId;
    expect(await hasFreshStepUp(sessionId)).toBe(false);

    expect(
      await verifyStepUp({ adminId: admin.id, sessionId, code: "12345" })
    ).toEqual({ ok: false, error: "invalid_code" });
    expect(
      await verifyStepUp({ adminId: admin.id, sessionId, code: "000000" })
    ).toEqual({ ok: false, error: "invalid_code" });
    expect(
      await db.adminAuditLog.count({ where: { action: "step_up.failed" } })
    ).toBe(1);

    expect(
      await verifyStepUp({
        adminId: admin.id,
        sessionId,
        code: await totpFromUri(totpUri),
      })
    ).toEqual({ ok: true });
    expect(await hasFreshStepUp(sessionId)).toBe(true);
    expect(
      await hasFreshStepUp(sessionId, new Date(Date.now() + 6 * 60 * 1000))
    ).toBe(false);

    // Another admin's session can't be stepped up with this code.
    const other = await signedInStaff("other@example.com", ["admin"]);
    const otherSession = await getAdminSession(other.jar.headers());
    if (otherSession.state !== "ok") throw new Error("not signed in");
    await verifyStepUp({
      adminId: admin.id,
      sessionId: otherSession.admin.sessionId,
      code: await totpFromUri(totpUri),
    });
    expect(await hasFreshStepUp(otherSession.admin.sessionId)).toBe(false);

    // 5 tries per 10 minutes (3 used above, plus the cross-session one).
    await verifyStepUp({ adminId: admin.id, sessionId, code: "000000" });
    expect(
      await verifyStepUp({
        adminId: admin.id,
        sessionId,
        code: await totpFromUri(totpUri),
      })
    ).toEqual({
      ok: false,
      error: "rate_limited",
    });
  });
});
