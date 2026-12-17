import { db } from "@/server/db/client";
import { resetDb } from "@/test-utils/db";
import { staff } from "@/test-utils/actors";
import { resetEnvForTests } from "@/server/env";
import { fakeKlecx, DEMO_DISPUTED_USER_ID, DEMO_USER_ID } from "@/server/klecx/fake";
import { getUserSubscription, listDisputes, runSubscriptionAction } from "@/server/services/subscriptions";
import { findKlecxRoute } from "@/lib/klecx/routes";
import { personTabsFor } from "@/lib/people/tabs";
import { navFor } from "@/lib/permissions/nav";
import { ROUTE_PERMISSIONS } from "@/lib/permissions/routes";
import { planChangeKind, previewCredits } from "@/lib/billing/plan-change";

/**
 * Guide Step 5.1 — subscriptions and their actions (the person's Billing tab,
 * Billing → Disputes), against the fake Klecx.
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

const base = (subscriptionId: string, userId = DEMO_USER_ID) => ({
  userId,
  subscriptionId,
  reason: "customer asked by email",
});

describe("Step 5.1 — routes, navigation, tab", () => {
  it("lists the six Klecx routes with their permissions", () => {
    expect(findKlecxRoute("GET", "/api/v1/admin/users/u1/subscription")?.permission).toBe("billing.read");
    expect(findKlecxRoute("GET", "/api/v1/admin/subscriptions")?.permission).toBe("billing.read");
    for (const p of ["cancel", "change-plan", "clear-dispute"])
      expect(findKlecxRoute("POST", `/api/v1/admin/subscriptions/s1/${p}`)?.permission).toBe("billing.manage");
    expect(findKlecxRoute("POST", "/api/v1/admin/refund-approvals")?.permission).toBe("billing.manage");
  });

  it("pages need billing.read; the Billing tab and Disputes show only with it", () => {
    expect(ROUTE_PERMISSIONS["/people/[userId]/billing"]).toBe("billing.read");
    expect(ROUTE_PERMISSIONS["/billing/disputes"]).toBe("billing.read");
    const disputes = (perms: string[]) => navFor(perms).flatMap((g) => g.items).some((i) => i.href === "/billing/disputes");
    expect(disputes(["billing.read"])).toBe(true);
    expect(disputes(["users.read"])).toBe(false);
    expect(personTabsFor("u1", ["users.read", "billing.read"]).map((t) => t.tab)).toEqual(["overview", "billing", "audit"]);
    expect(personTabsFor("u1", ["users.read"]).map((t) => t.tab)).not.toContain("billing");
  });
});

describe("Step 5.1 — read", () => {
  it("the person's subscription, refund check and plan catalog (billing.read)", async () => {
    const { actor } = await staff(["finance"]);
    const s = await getUserSubscription(actor, DEMO_USER_ID);
    expect(s.subscription).toMatchObject({ id: "subr_demo", plan: "STANDARD", status: "ACTIVE" });
    expect(s.subscription?.actions).toEqual({ cancelAtPeriodEnd: true, cancelNow: true, changePlan: true, clearDispute: false });
    expect(s.refund).toMatchObject({ eligible: true, rule: "renewal_7d" });
    expect(s.plans.map((p) => p.key)).toEqual(["FREE", "LITE", "STANDARD", "PRO"]);
  });

  it("refused without billing.read, before anything is sent", async () => {
    const { actor } = await staff(["operations"]);
    await expect(getUserSubscription(actor, DEMO_USER_ID)).rejects.toMatchObject({ code: "forbidden" });
    await expect(listDisputes(actor)).rejects.toMatchObject({ code: "forbidden" });
    expect(fakeKlecx.requests).toHaveLength(0);
  });

  it("Disputes lists only disputed subscriptions", async () => {
    const { actor } = await staff(["billing"]);
    const list = await listDisputes(actor);
    expect(list.items.map((i) => i.userId)).toEqual([DEMO_DISPUTED_USER_ID]);
    expect(list.items[0]).toMatchObject({ status: "DISPUTED", effectivePlan: "FREE", disputedAt: expect.any(String) });
    expect(fakeKlecx.requests.at(-1)?.path).toBe("/api/v1/admin/subscriptions?status=DISPUTED");
  });
});

describe("Step 5.1 — actions", () => {
  it("cancel at the period end and now: audited here, the reason signed into Klecx's token", async () => {
    const { actor } = await staff(["billing"]);
    const r1 = await runSubscriptionAction(actor, { ...base("subr_demo"), kind: "cancel", when: "period_end", idempotencyKey: "idem-c1" });
    expect(r1.message).toMatch(/Cancellation scheduled/);
    expect(fakeKlecx.subscription("subr_demo")?.cancelAtPeriodEnd).toBe(true);
    const req = fakeKlecx.requests.at(-1)!;
    expect(req).toMatchObject({ method: "POST", path: "/api/v1/admin/subscriptions/subr_demo/cancel", idempotencyKey: "idem-c1" });
    expect(req.claims?.reason).toBe("customer asked by email");

    const r2 = await runSubscriptionAction(actor, { ...base("subr_demo"), kind: "cancel", when: "now" });
    expect(r2.message).toMatch(/from Standard to Free/);
    expect(fakeKlecx.subscription("subr_demo")?.status).toBe("CANCELED");
    const rows = await db.adminAuditLog.findMany({ where: { adminId: actor.id, action: "subscription.cancelled" } });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ result: "ok", targetType: "user", targetId: DEMO_USER_ID, permission: "billing.manage" });
  });

  it("change plan with credits set to the plan; Klecx's refusal comes back", async () => {
    const { actor } = await staff(["billing"]);
    const r = await runSubscriptionAction(actor, {
      ...base("subr_demo"),
      kind: "change_plan",
      plan: "LITE",
      interval: "month",
      proration: "none",
      creditsAction: "set_to_plan",
    });
    expect(r.message).toMatch(/Plan changed to Lite \(monthly\)\. Credits −1,040\./);
    expect(fakeKlecx.subscription("subr_demo")).toMatchObject({ plan: "LITE" });
    await expect(
      runSubscriptionAction(actor, { ...base("subr_demo"), kind: "change_plan", plan: "LITE", interval: "month", proration: "none", creditsAction: "none" })
    ).rejects.toMatchObject({ code: "same_plan" });
  });

  it("checks fields before sending: plan, proration, the credit change's size, the reason", async () => {
    const { actor } = await staff(["billing"]);
    const bad = [
      { ...base("subr_demo"), kind: "change_plan", plan: "FREE", interval: "month", proration: "none", creditsAction: "none" },
      { ...base("subr_demo"), kind: "change_plan", plan: "PRO", interval: "month", proration: "later", creditsAction: "none" },
      { ...base("subr_demo"), kind: "change_plan", plan: "PRO", interval: "month", proration: "none", creditsAction: { adjust: 6000 } },
      { ...base("subr_demo"), kind: "cancel", when: "now", reason: "x" },
      { ...base("subr_demo"), kind: "refund_approval", amountCents: 0, note: "first purchase" },
      { ...base("../x"), kind: "cancel", when: "now" },
    ];
    for (const req of bad)
      await expect(runSubscriptionAction(actor, req as Parameters<typeof runSubscriptionAction>[1])).rejects.toMatchObject({
        code: expect.stringMatching(/invalid|not_found/),
      });
    expect(fakeKlecx.requests).toHaveLength(0);
  });

  it("needs billing.manage (Support and Finance only read)", async () => {
    for (const role of ["support", "finance"]) {
      const { actor } = await staff([role]);
      await expect(
        runSubscriptionAction(actor, { ...base("subr_demo"), kind: "cancel", when: "now" })
      ).rejects.toMatchObject({ code: "forbidden" });
    }
    expect(fakeKlecx.requests).toHaveLength(0);
  });

  it("clear a dispute, then record a refund approval", async () => {
    const { actor } = await staff(["billing"]);
    const r = await runSubscriptionAction(actor, { ...base("subr_demo_disputed", DEMO_DISPUTED_USER_ID), kind: "clear_dispute", status: "ACTIVE" });
    expect(r.message).toMatch(/Active/);
    expect((await listDisputes(actor)).items).toHaveLength(0);

    await runSubscriptionAction(actor, { ...base("subr_demo"), kind: "refund_approval", amountCents: 499, note: "renewal, nothing used" });
    const s = await getUserSubscription(actor, DEMO_USER_ID);
    expect(s.refundApprovals[0]).toMatchObject({ amountCents: 499, note: "renewal, nothing used", eligibleAtApproval: true });
    // The note stays in Klecx: this app's audit row holds ids only.
    const row = await db.adminAuditLog.findFirstOrThrow({ where: { adminId: actor.id, action: "subscription.refund_approved" } });
    expect(JSON.stringify(row.metadata)).not.toContain("nothing used");
  });
});

describe("Step 5.1 — change-plan preview", () => {
  it("names upgrades and downgrades like Klecx", () => {
    expect(planChangeKind({ plan: "LITE", interval: "month" }, { plan: "PRO", interval: "month" })).toBe("upgrade");
    expect(planChangeKind({ plan: "LITE", interval: "month" }, { plan: "LITE", interval: "year" })).toBe("upgrade");
    expect(planChangeKind({ plan: "PRO", interval: "year" }, { plan: "PRO", interval: "month" })).toBe("downgrade");
    expect(planChangeKind({ plan: "PRO", interval: "month" }, { plan: "LITE", interval: "month" })).toBe("downgrade");
    expect(planChangeKind({ plan: "PRO", interval: "month" }, { plan: "PRO", interval: "month" })).toBe("same");
  });

  it("computes the balances as Klecx's adjust() will", () => {
    const b = { planBalance: 300, topupBalance: 50 };
    expect(previewCredits(b, 800, "none")).toEqual({ ok: true, delta: 0, ...b });
    expect(previewCredits(b, 800, "set_to_plan")).toEqual({ ok: true, delta: 500, planBalance: 800, topupBalance: 50 });
    expect(previewCredits(b, 800, { adjust: 100 })).toEqual({ ok: true, delta: 100, planBalance: 400, topupBalance: 50 });
    expect(previewCredits(b, 800, { adjust: -320 })).toEqual({ ok: true, delta: -320, planBalance: 0, topupBalance: 30 });
    expect(previewCredits(b, 800, { adjust: -400 })).toMatchObject({ ok: false });
    expect(previewCredits(b, 800, { adjust: 6000 })).toMatchObject({ ok: false });
    expect(previewCredits(b, 800, { adjust: Number.NaN })).toMatchObject({ ok: false });
  });
});
