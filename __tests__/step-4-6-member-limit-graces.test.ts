import { db } from "@/server/db/client";
import { resetDb } from "@/test-utils/db";
import { staff } from "@/test-utils/actors";
import { resetEnvForTests } from "@/server/env";
import { fakeKlecx } from "@/server/klecx/fake";
import { KlecxError } from "@/server/klecx/client";
import { Refused } from "@/server/authz/permissions";
import {
  extendMemberLimitGrace,
  listMemberLimitGraces,
  parseMemberLimitGraceFilters,
  restoreMemberLimit,
  runMemberLimitGraceAction,
} from "@/server/services/member-limit-graces";
import { navFor } from "@/lib/permissions/nav";
import { KLECX_ROUTES } from "@/lib/klecx/routes";
import { ROUTE_PERMISSIONS } from "@/lib/permissions/routes";

/**
 * Guide Step 4.6 — collaborator-limit grace periods (`ADMIN_CONSOLE.md` §8),
 * against the in-process fake Klecx: People → Over collaborator limit
 * (list active/enforced graces, PII gating, extend 1–30 days, restore within
 * plan limit, audit rows and permission refusals).
 */

const savedFake = process.env.KLECX_FAKE;
const DAY = 86_400_000;

beforeEach(async () => {
  await resetDb();
  process.env.KLECX_FAKE = "true";
  resetEnvForTests();
  fakeKlecx.reset();
});

afterAll(async () => {
  if (savedFake === undefined) delete process.env.KLECX_FAKE;
  else process.env.KLECX_FAKE = savedFake;
  resetEnvForTests();
  await db.$disconnect();
});

describe("Step 4.6 — filters, nav and route registry", () => {
  it("parses valid state and cursor filters and drops invalid values", () => {
    expect(parseMemberLimitGraceFilters({ state: "active", cursor: "mlg_123" })).toEqual({
      state: "active",
      cursor: "mlg_123",
    });
    expect(parseMemberLimitGraceFilters({ state: "enforced" })).toEqual({
      state: "enforced",
    });
    expect(parseMemberLimitGraceFilters({ state: "invalid", cursor: "../bad" })).toEqual({});
  });

  it("shows Over collaborator limit in People nav only with users.read", () => {
    const withRead = navFor(["users.read"]).flatMap((g) => g.items);
    expect(withRead.some((i) => i.href === "/people/member-limit-graces")).toBe(true);
    const withoutRead = navFor(["costs.read"]).flatMap((g) => g.items);
    expect(withoutRead.some((i) => i.href === "/people/member-limit-graces")).toBe(false);
    expect(ROUTE_PERMISSIONS["/people/member-limit-graces"]).toBe("users.read");
    expect(KLECX_ROUTES.some((r) => r.path === "/api/v1/admin/member-limit-graces")).toBe(true);
  });
});

describe("Step 4.6 — listMemberLimitGraces()", () => {
  it("refuses an admin without users.read and audits the refusal", async () => {
    const { actor: finance } = await staff(["finance"]);
    await expect(listMemberLimitGraces(finance, {})).rejects.toBeInstanceOf(Refused);
    expect(fakeKlecx.requests).toHaveLength(0);
    const audit = await db.adminAuditLog.findFirst({
      where: { action: "member_limit_grace.listed" },
    });
    expect(audit?.result).toBe("refused");
  });

  it("lists active and enforced graces with counts and masks PII without users.pii", async () => {
    fakeKlecx.clearMemberLimitGraces();
    fakeKlecx.setMemberLimitGrace({
      id: "mlg_act",
      ownerId: "usr_active_owner",
      ownerName: "Ada Lovelace",
      ownerEmail: "ada@example.com",
      plan: "STANDARD",
      collaborators: 4,
      limit: 1,
      currentLimit: 1,
      suspendedMembersCount: 0,
      graceEndsAt: new Date(Date.now() + 5 * DAY).toISOString(),
      enforcedAt: null,
    });
    fakeKlecx.setMemberLimitGrace({
      id: "mlg_enf",
      ownerId: "usr_enforced_owner",
      ownerName: "Grace Hopper",
      ownerEmail: "grace@example.com",
      plan: "FREE",
      collaborators: 0,
      limit: 0,
      currentLimit: 0,
      suspendedMembersCount: 2,
      graceEndsAt: new Date(Date.now() - 2 * DAY).toISOString(),
      enforcedAt: new Date(Date.now() - DAY).toISOString(),
    });

    // Operations has users.read without users.pii.
    const { actor: ops } = await staff(["operations"]);
    const masked = await listMemberLimitGraces(ops, {});
    expect(masked.hasPii).toBe(false);
    expect(masked.counts).toEqual({ active: 1, enforced: 1 });
    const act = masked.items.find((i) => i.ownerId === "usr_active_owner")!;
    expect(act.ownerName).toBeNull();
    expect(act.ownerEmailMasked).toBe(true);
    expect(act.ownerEmail).not.toBe("ada@example.com");

    // Support has users.read + users.pii.
    const { actor: support } = await staff(["support"]);
    const enforced = await listMemberLimitGraces(support, { state: "enforced" });
    expect(enforced.hasPii).toBe(true);
    expect(enforced.items).toHaveLength(1);
    expect(enforced.items[0]!.ownerName).toBe("Grace Hopper");
    expect(enforced.items[0]!.ownerEmail).toBe("grace@example.com");
    expect(enforced.items[0]!.suspendedMembersCount).toBe(2);
  });
});

describe("Step 4.6 — extendMemberLimitGrace() and restoreMemberLimit()", () => {
  it("refuses extend and restore without collaborators.manage before calling Klecx", async () => {
    const { actor: ops } = await staff(["operations"]);
    await expect(
      extendMemberLimitGrace(ops, {
        userId: "usr_demo",
        days: 7,
        reason: "Customer asked for more time",
      })
    ).rejects.toBeInstanceOf(Refused);
    await expect(
      restoreMemberLimit(ops, {
        userId: "usr_demo",
        reason: "Customer upgraded",
      })
    ).rejects.toBeInstanceOf(Refused);
    expect(fakeKlecx.requests).toHaveLength(0);
  });

  it("validates days (1–30) and reason (3–500)", async () => {
    const { actor: support } = await staff(["support"]);
    await expect(
      extendMemberLimitGrace(support, { userId: "usr_demo", days: 0, reason: "valid reason" })
    ).rejects.toBeInstanceOf(Refused);
    await expect(
      extendMemberLimitGrace(support, { userId: "usr_demo", days: 31, reason: "valid reason" })
    ).rejects.toBeInstanceOf(Refused);
    await expect(
      extendMemberLimitGrace(support, { userId: "usr_demo", days: 7, reason: "no" })
    ).rejects.toBeInstanceOf(Refused);
    expect(fakeKlecx.requests).toHaveLength(0);
  });

  it("extends an active grace period and audits in admin_audit_log", async () => {
    const { actor: support } = await staff(["support"]);
    const before = await listMemberLimitGraces(support, { state: "active" });
    const origEnds = Date.parse(before.items[0]!.graceEndsAt);

    const res = await runMemberLimitGraceAction(support, {
      kind: "extend",
      userId: "usr_demo",
      days: 10,
      reason: "Support gesture while team migrates",
      idempotencyKey: "idem-extend-1",
    });
    expect(res.message).toContain("10 days");

    const after = await listMemberLimitGraces(support, { state: "active" });
    expect(Date.parse(after.items[0]!.graceEndsAt) - origEnds).toBe(10 * DAY);

    const audit = await db.adminAuditLog.findFirst({
      where: { action: "user.member_limit_grace_extended" },
    });
    expect(audit).not.toBeNull();
    expect(audit!.result).toBe("ok");
    expect(audit!.targetType).toBe("user");
    expect(audit!.targetId).toBe("usr_demo");
    expect(audit!.reason).toBe("Support gesture while team migrates");
  });

  it("surfaces Klecx 409 when extending an already-enforced grace", async () => {
    fakeKlecx.setMemberLimitGrace({
      ownerId: "usr_enf_409",
      enforcedAt: new Date(Date.now() - DAY).toISOString(),
      suspendedMembersCount: 2,
    });
    const { actor: support } = await staff(["support"]);
    await expect(
      extendMemberLimitGrace(support, {
        userId: "usr_enf_409",
        days: 7,
        reason: "Trying to extend enforced grace",
      })
    ).rejects.toBeInstanceOf(KlecxError);

    const audit = await db.adminAuditLog.findFirst({
      where: { action: "user.member_limit_grace_extended", targetId: "usr_enf_409" },
    });
    expect(audit?.result).toBe("refused");
  });

  it("refuses Restore while the grace runs and the owner is still over the limit (it would cancel the grace)", async () => {
    fakeKlecx.setMemberLimitGrace({
      ownerId: "usr_active_over",
      plan: "FREE",
      collaborators: 3,
      limit: 0,
      currentLimit: 0,
      suspendedMembersCount: 0,
      enforcedAt: null,
    });
    const { actor: support } = await staff(["support"]);
    await expect(
      runMemberLimitGraceAction(support, {
        kind: "restore",
        userId: "usr_active_over",
        reason: "Trying to restore during grace",
      })
    ).rejects.toMatchObject({ code: "grace_active" });
    const after = await listMemberLimitGraces(support, {});
    expect(after.items.some((i) => i.ownerId === "usr_active_over")).toBe(true);
  });

  it("restores within plan limit, clears the grace, and audits in admin_audit_log", async () => {
    fakeKlecx.setMemberLimitGrace({
      ownerId: "usr_restorable",
      plan: "PRO",
      collaborators: 1,
      limit: 1,
      currentLimit: 3,
      suspendedMembersCount: 2,
      enforcedAt: new Date(Date.now() - DAY).toISOString(),
    });
    const { actor: support } = await staff(["support"]);
    const res = await runMemberLimitGraceAction(support, {
      kind: "restore",
      userId: "usr_restorable",
      reason: "Owner upgraded to Pro",
      idempotencyKey: "idem-restore-1",
    });
    expect(res.message).toContain("Restored 2 suspended memberships");

    const after = await listMemberLimitGraces(support, {});
    expect(after.items.some((i) => i.ownerId === "usr_restorable")).toBe(false);

    const audit = await db.adminAuditLog.findFirst({
      where: { action: "user.member_limit_restored", targetId: "usr_restorable" },
    });
    expect(audit?.result).toBe("ok");
    expect(audit?.reason).toBe("Owner upgraded to Pro");
  });
});
