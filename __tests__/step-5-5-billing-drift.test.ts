import { db } from "@/server/db/client";
import { resetDb } from "@/test-utils/db";
import { staff } from "@/test-utils/actors";
import { resetEnvForTests } from "@/server/env";
import { fakeKlecx, DEMO_USER_ID } from "@/server/klecx/fake";
import { listBillingDrifts, runBillingDriftAction } from "@/server/services/billing-drifts";
import { findKlecxRoute } from "@/lib/klecx/routes";
import { navFor } from "@/lib/permissions/nav";
import { ROUTE_PERMISSIONS } from "@/lib/permissions/routes";

/**
 * Guide Step 5.5 — subscriptions out of step with Creem (Billing → Drift),
 * against the fake Klecx (demo drift `drift_demo` on `subr_demo`: a missed
 * renewal, Creem's period ends a month later).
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

const base = { driftId: "drift_demo", userId: DEMO_USER_ID, reason: "missed renewal webhook" };

describe("Step 5.5 — routes and navigation", () => {
  it("lists the three Klecx routes with their permissions", () => {
    expect(findKlecxRoute("GET", "/api/v1/admin/billing-drifts")?.permission).toBe("billing.read");
    expect(findKlecxRoute("POST", "/api/v1/admin/billing-drifts/d1/resync")?.permission).toBe("billing.manage");
    expect(findKlecxRoute("POST", "/api/v1/admin/billing-drifts/d1/dismiss")?.permission).toBe("billing.manage");
  });

  it("the page needs billing.read and shows in the Billing group only with it", () => {
    expect(ROUTE_PERMISSIONS["/billing/drift"]).toBe("billing.read");
    const drift = (perms: string[]) =>
      navFor(perms).find((g) => g.group === "Billing")?.items.some((i) => i.href === "/billing/drift") ?? false;
    expect(drift(["billing.read"])).toBe(true);
    expect(drift(["users.read"])).toBe(false);
  });
});

describe("Step 5.5 — list", () => {
  it("open drifts with both sides, counts; resolved ones name the admin from this database", async () => {
    const { actor } = await staff(["billing"]);
    const open = await listBillingDrifts(actor);
    expect(open.counts).toEqual({ open: 1, resolved: 0 });
    expect(open.items[0]).toMatchObject({
      id: "drift_demo",
      userId: DEMO_USER_ID,
      reasons: ["period_end"],
      local: { status: "ACTIVE", plan: "STANDARD" },
      provider: { status: "active", plan: "STANDARD" },
      current: { status: "ACTIVE" },
      actions: { resync: true, dismiss: true },
      resolvedByName: null,
    });
    expect(fakeKlecx.requests.at(-1)?.path).toBe("/api/v1/admin/billing-drifts?state=open");

    await runBillingDriftAction(actor, { ...base, kind: "dismiss" });
    const resolved = await listBillingDrifts(actor, { state: "resolved" });
    expect(resolved.items[0]).toMatchObject({ resolution: "dismissed", resolvedByAdminId: actor.id, resolveReason: "missed renewal webhook" });
    expect(resolved.items[0]!.resolvedByName).toBeTruthy();
    expect((await listBillingDrifts(actor)).items).toHaveLength(0);
  });

  it("refused without billing.read, before anything is sent (audited)", async () => {
    const { actor } = await staff(["operations"]);
    await expect(listBillingDrifts(actor)).rejects.toMatchObject({ code: "forbidden" });
    expect(fakeKlecx.requests).toHaveLength(0);
    expect(await db.adminAuditLog.count({ where: { action: "billing_drift.listed", result: "refused" } })).toBe(1);
  });
});

describe("Step 5.5 — actions", () => {
  it("re-sync: Klecx applies Creem's state, audited here with the drift id, reason signed into the token", async () => {
    const { actor } = await staff(["billing"]);
    const providerEnd = fakeKlecx.billingDrift("drift_demo")!.provider.currentPeriodEnd;
    const r = await runBillingDriftAction(actor, { ...base, kind: "resync", idempotencyKey: "idem-r1" });
    expect(r.message).toMatch(/Re-synced from Creem: the subscription is now Active, Standard \(monthly\)\. No credits were added/);
    expect(fakeKlecx.subscription("subr_demo")?.currentPeriodEnd).toBe(providerEnd);
    expect(fakeKlecx.billingDrift("drift_demo")).toMatchObject({ resolution: "resynced" });
    const req = fakeKlecx.requests.at(-1)!;
    expect(req).toMatchObject({ method: "POST", path: "/api/v1/admin/billing-drifts/drift_demo/resync", idempotencyKey: "idem-r1" });
    expect(req.claims?.reason).toBe("missed renewal webhook");
    const row = await db.adminAuditLog.findFirst({ where: { action: "billing_drift.resynced" } });
    expect(row).toMatchObject({ result: "ok", targetType: "user", targetId: DEMO_USER_ID, permission: "billing.manage" });
    expect(row?.metadata).toMatchObject({ driftId: "drift_demo" });

    // Already resolved: Klecx's refusal comes back and is audited as refused.
    await expect(runBillingDriftAction(actor, { ...base, kind: "resync" })).rejects.toMatchObject({ code: "drift_resolved" });
    expect(await db.adminAuditLog.count({ where: { action: "billing_drift.resynced", result: "refused" } })).toBe(1);
  });

  it("re-sync of a subscription missing at Creem is refused by Klecx", async () => {
    const { actor } = await staff(["billing"]);
    const id = fakeKlecx.addBillingDrift({
      subscriptionId: "subr_demo",
      reasons: ["missing_at_provider"],
      provider: { status: null, plan: null, interval: null, currentPeriodEnd: null },
    });
    await expect(runBillingDriftAction(actor, { ...base, driftId: id, kind: "resync" })).rejects.toMatchObject({ code: "missing_at_provider" });
    expect(fakeKlecx.subscription("subr_demo")?.status).toBe("ACTIVE");
  });

  it("dismiss sends the reason; nothing else changes", async () => {
    const { actor } = await staff(["billing"]);
    const before = { ...fakeKlecx.subscription("subr_demo")! };
    const r = await runBillingDriftAction(actor, { ...base, kind: "dismiss" });
    expect(r.message).toMatch(/Dismissed/);
    expect(fakeKlecx.billingDrift("drift_demo")).toMatchObject({ resolution: "dismissed", resolveReason: "missed renewal webhook" });
    expect(fakeKlecx.subscription("subr_demo")).toMatchObject({ status: before.status, currentPeriodEnd: before.currentPeriodEnd });
    expect(await db.adminAuditLog.count({ where: { action: "billing_drift.dismissed", result: "ok" } })).toBe(1);
  });

  it("refused without billing.manage or with a bad reason or id, before anything is sent", async () => {
    const { actor: reader } = await staff(["finance"]);
    await expect(runBillingDriftAction(reader, { ...base, kind: "resync" })).rejects.toMatchObject({ code: "forbidden" });
    const { actor } = await staff(["billing"]);
    await expect(runBillingDriftAction(actor, { ...base, kind: "dismiss", reason: "x" })).rejects.toMatchObject({ code: "invalid" });
    await expect(runBillingDriftAction(actor, { ...base, kind: "resync", driftId: "../x" })).rejects.toMatchObject({ code: "not_found" });
    expect(fakeKlecx.requests).toHaveLength(0);
  });
});
