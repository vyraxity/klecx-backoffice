import { db } from "@/server/db/client";
import { resetDb } from "@/test-utils/db";
import { staff } from "@/test-utils/actors";
import { resetEnvForTests } from "@/server/env";
import { fakeKlecx } from "@/server/klecx/fake";
import { KlecxError } from "@/server/klecx/client";
import { Refused } from "@/server/authz/permissions";
import { decideApproval } from "@/server/services/approvals";
import {
  ADJUST_ACTION,
  adjustCredits,
  adjustDecision,
  getCreditHistory,
  getCredits,
  getUsage,
  listAdjustments,
  openAdjustmentRequests,
  parseHistoryFilters,
  runApprovedAdjustment,
} from "@/server/services/credits";
import { personTabsFor } from "@/lib/people/tabs";
import { navFor } from "@/lib/permissions/nav";
import { KLECX_ROUTES } from "@/lib/klecx/routes";
import { ROUTE_PERMISSIONS } from "@/lib/permissions/routes";

/**
 * Guide Step 5.2 — credits, against the in-process fake Klecx: the Credits
 * tab's reads, Adjust credits within the role limits (per adjustment and per
 * day), four-eyes requests above them (or above 5,000), Run once after
 * approval, and Billing → Adjustments from this app's audit log.
 */

const savedFake = process.env.KLECX_FAKE;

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

function person(plan = 100, topup = 0) {
  const id = fakeKlecx.addUser();
  fakeKlecx.setCredits(id, plan, topup);
  return id;
}

const adjustWrites = () =>
  fakeKlecx.requests.filter(
    (r) => r.method === "POST" && r.path.endsWith("/credits/adjust")
  );

const req = (
  userId: string,
  delta: number,
  extra: Partial<Parameters<typeof adjustCredits>[1]> = {}
) => ({
  userId,
  delta,
  category: "support_gesture" as const,
  reason: "Customer was charged twice",
  ...extra,
});

describe("Step 5.2 — wiring", () => {
  it("lists the routes, pages, tab and nav item with their permissions", () => {
    const route = (m: string, p: string) =>
      KLECX_ROUTES.find((r) => r.method === m && r.path === p)?.permission;
    expect(route("GET", "/api/v1/admin/users/:id/credits")).toBe(
      "credits.read"
    );
    expect(route("POST", "/api/v1/admin/users/:id/credits/adjust")).toBe(
      "credits.adjust"
    );
    expect(route("GET", "/api/v1/admin/users/:id/credit-history")).toBe(
      "credits.read"
    );
    for (const p of ["summary", "timeseries", "by-member"])
      expect(route("GET", `/api/v1/admin/users/:id/usage/${p}`)).toBe(
        "credits.read"
      );

    expect(ROUTE_PERMISSIONS["/people/[userId]/credits"]).toBe("credits.read");
    expect(ROUTE_PERMISSIONS["/billing/adjustments"]).toBe("credits.read");
    expect(ROUTE_PERMISSIONS["/api/people/[userId]/credit-history"]).toBe(
      "credits.read"
    );
    expect(
      personTabsFor("u1", ["users.read", "credits.read"]).map((t) => t.tab)
    ).toEqual(expect.arrayContaining(["overview", "credits"]));
    expect(personTabsFor("u1", ["users.read"]).map((t) => t.tab)).not.toContain(
      "credits"
    );
    const hrefs = (perms: string[]) =>
      navFor(perms).flatMap((g) => g.items.map((i) => i.href));
    expect(hrefs(["credits.read"])).toContain("/billing/adjustments");
    expect(hrefs(["users.read"])).not.toContain("/billing/adjustments");
  });

  it("parses the history filters", () => {
    expect(parseHistoryFilters({ type: "grants", cursor: "abc_1" })).toEqual({
      type: "grants",
      cursor: "abc_1",
    });
    expect(
      parseHistoryFilters({ type: "nope", cursor: "bad cursor!" })
    ).toEqual({ type: "all" });
  });

  it("decides when an adjustment needs approval (guide A3)", () => {
    const support = { creditAdjustLimit: 500, creditAdjustDailyLimit: 2000 };
    expect(adjustDecision(support, 500, 0)).toEqual({ needsApproval: false });
    expect(adjustDecision(support, -500, 1500)).toEqual({
      needsApproval: false,
    });
    expect(adjustDecision(support, 501, 0)).toEqual({
      needsApproval: true,
      why: "over_limit",
    });
    expect(adjustDecision(support, 100, 1950)).toEqual({
      needsApproval: true,
      why: "over_daily_limit",
    });
    expect(
      adjustDecision(
        { creditAdjustLimit: 5000, creditAdjustDailyLimit: null },
        5001,
        0
      )
    ).toEqual({ needsApproval: true, why: "over_hard_limit" });
    expect(
      adjustDecision(
        { creditAdjustLimit: null, creditAdjustDailyLimit: null },
        1,
        0
      )
    ).toEqual({ needsApproval: true, why: "no_limit" });
  });
});

describe("Step 5.2 — reads", () => {
  it("shows the balance, the history and the usage", async () => {
    const { actor } = await staff(["support"]);
    const c = await getCredits(actor, "usr_demo");
    expect(c.balance.total).toBe(640);
    expect(c.nextGrant.explanation).toMatch(/renewal/);
    const h = await getCreditHistory(actor, "usr_demo", { type: "all" });
    expect(h.entries.map((e) => e.type)).toEqual(["usage", "grant"]);
    const u = await getUsage(actor, "usr_demo", "current");
    expect(u.summary.used).toBe(160);
    expect(u.timeseries.points).toHaveLength(30);
    expect(u.members.members[0]).toMatchObject({
      isAccountOwner: true,
      name: "Demo Person",
    });
  });

  it("refuses an admin without credits.read before calling Klecx", async () => {
    const { actor } = await staff(["operations"]);
    await expect(getCredits(actor, "usr_demo")).rejects.toBeInstanceOf(Refused);
    expect(fakeKlecx.requests).toHaveLength(0);
  });
});

describe("Step 5.2 — adjusting", () => {
  it("runs within the limit at once, signs the limits, audits delta and category", async () => {
    const { actor } = await staff(["support"]);
    const id = person(100);
    const out = await adjustCredits(
      actor,
      req(id, 100, { idempotencyKey: "form-1" })
    );
    expect(out).toMatchObject({ kind: "done", balance: 200 });
    expect(fakeKlecx.credits(id)).toEqual({
      plan: 100,
      topup: 100,
      total: 200,
    });

    const [w] = adjustWrites();
    expect(w!.idempotencyKey).toBe("form-1");
    expect(w!.claims).toMatchObject({
      credits: { limit: 500, dailyLimit: 2000 },
    });
    expect(w!.claims).not.toHaveProperty("approvalId");

    const row = await db.adminAuditLog.findFirstOrThrow({
      where: { action: ADJUST_ACTION },
    });
    expect(row).toMatchObject({
      result: "ok",
      targetId: id,
      reason: "Customer was charged twice",
      permission: "credits.adjust",
    });
    expect(row.metadata).toMatchObject({
      delta: 100,
      category: "support_gesture",
      idempotencyKey: "form-1",
    });

    // The same form submission again changes nothing.
    const again = await adjustCredits(
      actor,
      req(id, 100, { idempotencyKey: "form-1" })
    );
    expect(again.message).toMatch(/already/);
    expect(fakeKlecx.credits(id)!.total).toBe(200);
  });

  it("validates the input and refuses removing more than the balance", async () => {
    const { actor } = await staff(["support"]);
    const id = person(50);
    await expect(adjustCredits(actor, req(id, 0))).rejects.toMatchObject({
      code: "invalid",
    });
    await expect(
      adjustCredits(actor, req(id, 10, { reason: "x" }))
    ).rejects.toMatchObject({ code: "invalid" });
    await expect(
      adjustCredits(actor, req(id, 10, { category: "nope" as never }))
    ).rejects.toMatchObject({ code: "invalid" });
    await expect(adjustCredits(actor, req(id, -51))).rejects.toMatchObject({
      code: "insufficient_balance",
    });
    expect(fakeKlecx.credits(id)!.total).toBe(50);
    const refused = await db.adminAuditLog.findFirstOrThrow({
      where: { action: ADJUST_ACTION },
    });
    expect(refused.result).toBe("refused");
  });

  it("refuses staff without credits.adjust (audited, nothing sent)", async () => {
    const { actor } = await staff(["operations"]);
    const id = person();
    await expect(adjustCredits(actor, req(id, 10))).rejects.toMatchObject({
      code: "forbidden",
    });
    expect(adjustWrites()).toHaveLength(0);
    expect(
      await db.adminAuditLog.count({
        where: { action: ADJUST_ACTION, result: "refused" },
      })
    ).toBe(1);
  });

  it("counts the day's adjustments against the daily limit", async () => {
    const { actor } = await staff(["support"]);
    const id = person(10_000);
    for (let i = 0; i < 4; i++)
      expect(
        (await adjustCredits(actor, req(id, i % 2 ? -500 : 500))).kind
      ).toBe("done");
    const fifth = await adjustCredits(actor, req(id, 1));
    expect(fifth.kind).toBe("approval_requested");
    expect(adjustWrites()).toHaveLength(4);
  });

  it("above the limit: an approval request, approved by another person, run once", async () => {
    const requester = await staff(["support"]);
    const approver = await staff(["billing"]);
    const id = person(100);

    const asked = await adjustCredits(
      requester.actor,
      req(id, 6000, { category: "lost_payment" })
    );
    expect(asked.kind).toBe("approval_requested");
    expect(adjustWrites()).toHaveLength(0);
    const approvalId = (asked as { approvalId: string }).approvalId;
    const pending = await db.approvalRequest.findUniqueOrThrow({
      where: { id: approvalId },
    });
    expect(pending).toMatchObject({
      kind: "credit_adjustment",
      status: "PENDING",
      targetUserId: id,
      payload: { delta: 6000, category: "lost_payment" },
    });
    expect(
      (await openAdjustmentRequests(requester.actor, id))[0]
    ).toMatchObject({ status: "PENDING", canRun: false });

    // Billing has no approvals.decide (only the Owner and Admins do by default).
    await expect(
      decideApproval(approver.actor, { approvalId, decision: "approve" })
    ).rejects.toBeInstanceOf(Refused);
    const owner = await staff(["admin"]);
    await decideApproval(owner.actor, { approvalId, decision: "approve" });
    expect(
      (await openAdjustmentRequests(requester.actor, id))[0]
    ).toMatchObject({ status: "APPROVED", canRun: true });

    // A third person can't run it.
    await expect(
      runApprovedAdjustment(approver.actor, approvalId)
    ).rejects.toMatchObject({ code: "forbidden" });

    // Klecx fails: the approval stays usable.
    fakeKlecx.failNext(503, "unavailable", "Down");
    await expect(
      runApprovedAdjustment(requester.actor, approvalId)
    ).rejects.toBeInstanceOf(KlecxError);
    expect(
      (
        await db.approvalRequest.findUniqueOrThrow({
          where: { id: approvalId },
        })
      ).status
    ).toBe("APPROVED");

    const ran = await runApprovedAdjustment(requester.actor, approvalId);
    expect(ran).toMatchObject({ kind: "done", balance: 6100 });
    const write = adjustWrites().at(-1)!;
    expect(write.idempotencyKey).toBe(`approval-${approvalId}`);
    expect(write.claims).toMatchObject({
      approvalId,
      credits: { limit: 500, dailyLimit: 2000, approvedDelta: 6000 },
    });
    expect(
      (
        await db.approvalRequest.findUniqueOrThrow({
          where: { id: approvalId },
        })
      ).status
    ).toBe("EXECUTED");

    await expect(
      runApprovedAdjustment(owner.actor, approvalId)
    ).rejects.toMatchObject({ code: "conflict" });
    expect(fakeKlecx.credits(id)!.total).toBe(6100);

    // Approved adjustments don't count toward the requester's daily limit.
    expect((await adjustCredits(requester.actor, req(id, 500))).kind).toBe(
      "done"
    );
  });

  it("Billing → Adjustments lists every adjustment and monthly totals per category", async () => {
    const { actor } = await staff(["billing"]);
    const id = person(1000);
    await adjustCredits(
      actor,
      req(id, 300, { category: "outage_compensation" })
    );
    await adjustCredits(actor, req(id, -100, { category: "correction" }));
    await adjustCredits(
      actor,
      req(id, 50, { category: "outage_compensation" })
    );
    const { items, months, nextCursor } = await listAdjustments(actor);
    expect(items.map((i) => i.delta)).toEqual([50, -100, 300]);
    expect(items[0]).toMatchObject({
      userId: id,
      category: "outage_compensation",
      reason: "Customer was charged twice",
      approvalId: null,
    });
    expect(nextCursor).toBeNull();
    expect(months).toHaveLength(1);
    expect(months[0]!.byCategory.outage_compensation).toEqual({
      net: 350,
      added: 350,
      removed: 0,
      count: 2,
    });
    expect(months[0]!.byCategory.correction).toEqual({
      net: -100,
      added: 0,
      removed: 100,
      count: 1,
    });
    expect(months[0]!.total).toEqual({
      net: 250,
      added: 350,
      removed: 100,
      count: 3,
    });

    const page = await listAdjustments(actor, { limit: 2 });
    expect(page.items).toHaveLength(2);
    const next = await listAdjustments(actor, {
      limit: 2,
      cursor: page.nextCursor!,
    });
    expect(next.items.map((i) => i.delta)).toEqual([300]);
  });
});
