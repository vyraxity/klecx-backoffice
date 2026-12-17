import { db } from "@/server/db/client";
import { resetDb } from "@/test-utils/db";
import { staff } from "@/test-utils/actors";
import { resetEnvForTests } from "@/server/env";
import { fakeKlecx, DEMO_USER_ID } from "@/server/klecx/fake";
import {
  billingEventsQuery,
  getBillingEvent,
  getUserCheckouts,
  listBillingEvents,
  rerunBillingEvent,
} from "@/server/services/billing-events";
import { findKlecxRoute } from "@/lib/klecx/routes";
import { navFor } from "@/lib/permissions/nav";
import { ROUTE_PERMISSIONS } from "@/lib/permissions/routes";
import { billingEventStatusView } from "@/lib/billing/labels";

/**
 * Guide Step 5.3 — billing events inbox, re-run and checkouts (Billing →
 * Events inbox, the event page, the person's Billing tab), against the fake Klecx.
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

describe("Step 5.3 — routes and navigation", () => {
  it("lists the four Klecx routes with their permissions", () => {
    expect(findKlecxRoute("GET", "/api/v1/admin/billing-events")?.permission).toBe("billing.read");
    expect(findKlecxRoute("GET", "/api/v1/admin/billing-events/e1")?.permission).toBe("billing.read");
    expect(findKlecxRoute("POST", "/api/v1/admin/billing-events/e1/rerun")?.permission).toBe("billing.manage");
    expect(findKlecxRoute("GET", "/api/v1/admin/users/u1/checkouts")?.permission).toBe("billing.read");
  });

  it("pages need billing.read; the inbox shows in the nav only with it", () => {
    expect(ROUTE_PERMISSIONS["/billing/events"]).toBe("billing.read");
    expect(ROUTE_PERMISSIONS["/billing/events/[eventId]"]).toBe("billing.read");
    const has = (perms: string[]) => navFor(perms).flatMap((g) => g.items).some((i) => i.href === "/billing/events");
    expect(has(["billing.read"])).toBe(true);
    expect(has(["users.read"])).toBe(false);
  });

  it("only known, well-formed filters reach Klecx", () => {
    expect(String(billingEventsQuery({ attention: true, status: "FAILED", type: "subscription.paid", reason: "user_not_found" }))).toBe(
      "attention=1&status=FAILED&type=subscription.paid&reason=user_not_found"
    );
    expect(String(billingEventsQuery({ status: "BOGUS", type: "a b&c", cursor: "../x", limit: 500 }))).toBe("");
  });

  it("a stuck RECEIVED event shows as stuck", () => {
    expect(billingEventStatusView({ status: "RECEIVED", needsAttention: true }).label).toBe("Stuck");
    expect(billingEventStatusView({ status: "PROCESSED", needsAttention: false }).tone).toBe("success");
  });
});

describe("Step 5.3 — read", () => {
  it("the inbox lists events needing attention, with the count", async () => {
    const { actor } = await staff(["finance"]);
    const list = await listBillingEvents(actor, { attention: true });
    expect(list.items.map((e) => e.id).sort()).toEqual(["bev_demo_failed", "bev_demo_unmatched"]);
    expect(list.attentionCount).toBe(2);
    expect(fakeKlecx.requests.at(-1)?.path).toBe("/api/v1/admin/billing-events?attention=1");
    // All events, filtered by person.
    const mine = await listBillingEvents(actor, { userId: DEMO_USER_ID });
    expect(mine.items.every((e) => e.userId === DEMO_USER_ID)).toBe(true);
  });

  it("the event page: payload masked without users.pii, suggested account by the buyer's email", async () => {
    const { actor } = await staff(["finance"]); // no users.pii
    const e = await getBillingEvent(actor, "bev_demo_unmatched");
    expect(e.payloadMasked).toBe(true);
    expect(JSON.stringify(e.payload)).not.toContain("demo.person@example.com");
    expect(e.suggestedUsers).toEqual([expect.objectContaining({ userId: DEMO_USER_ID, emailMasked: true })]);
    const { actor: billing } = await staff(["billing"]); // users.pii
    expect(JSON.stringify((await getBillingEvent(billing, "bev_demo_unmatched")).payload)).toContain("demo.person@example.com");
  });

  it("checkouts with their events side by side, and unmatched events naming the person's email", async () => {
    const { actor } = await staff(["billing"]);
    const c = await getUserCheckouts(actor, DEMO_USER_ID);
    expect(c.checkouts.map((x) => [x.id, x.state])).toEqual([
      ["co_demo_open", "no_payment"],
      ["co_demo_paid", "active"],
    ]);
    expect(c.checkouts[1]!.events.map((e) => e.id)).toEqual(["bev_demo_paid"]);
    expect(c.unmatchedEvents.map((e) => e.id)).toEqual(["bev_demo_unmatched"]);
  });

  it("refused without billing.read, before anything is sent; bad ids never sent", async () => {
    const { actor } = await staff(["operations"]);
    await expect(listBillingEvents(actor)).rejects.toMatchObject({ code: "forbidden" });
    await expect(getUserCheckouts(actor, DEMO_USER_ID)).rejects.toMatchObject({ code: "forbidden" });
    const { actor: finance } = await staff(["finance"]);
    await expect(getBillingEvent(finance, "../meta")).rejects.toMatchObject({ code: "not_found" });
    expect(fakeKlecx.requests).toHaveLength(0);
  });
});

describe("Step 5.3 — re-run", () => {
  it("after the checkout exists again, a re-run applies the event; audited here with Klecx's result", async () => {
    const { actor } = await staff(["billing"]);
    fakeKlecx.addBillingEvent({ id: "bev_t_link", requestId: "co_t_link" });
    const still = await rerunBillingEvent(actor, { eventId: "bev_t_link", reason: "customer says they paid" });
    expect(still).toMatchObject({ status: "IGNORED" });
    expect(still.message).toMatch(/nothing changed/);

    fakeKlecx.addCheckout({ id: "co_t_link", userId: DEMO_USER_ID });
    const r = await rerunBillingEvent(actor, { eventId: "bev_t_link", reason: "checkout restored", idempotencyKey: "idem-rr1" });
    expect(r).toMatchObject({ status: "PROCESSED" });
    expect(fakeKlecx.billingEvent("bev_t_link")).toMatchObject({ status: "PROCESSED", userId: DEMO_USER_ID });
    const req = fakeKlecx.requests.at(-1)!;
    expect(req).toMatchObject({ method: "POST", path: "/api/v1/admin/billing-events/bev_t_link/rerun", idempotencyKey: "idem-rr1" });
    expect(req.claims?.reason).toBe("checkout restored");

    // Never twice: Klecx refuses an applied event; the refusal is audited here.
    await expect(rerunBillingEvent(actor, { eventId: "bev_t_link", reason: "again please" })).rejects.toMatchObject({
      code: "event_already_processed",
    });
    const rows = await db.adminAuditLog.findMany({ where: { adminId: actor.id, action: "billing_event.rerun" }, orderBy: { createdAt: "asc" } });
    expect(rows.map((r) => r.result)).toEqual(["ok", "ok", "refused"]);
    expect(rows[0]).toMatchObject({ targetType: "billing_event", targetId: "bev_t_link", permission: "billing.manage" });
  });

  it("re-run for a person: only an event that matched nobody; the audit row is on the person", async () => {
    const { actor } = await staff(["billing"]);
    const r = await rerunBillingEvent(actor, { eventId: "bev_demo_unmatched", forUserId: DEMO_USER_ID, reason: "confirmed by email" });
    expect(r.message).toMatch(new RegExp(`Applied to ${DEMO_USER_ID}`));
    expect(fakeKlecx.billingEvent("bev_demo_unmatched")).toMatchObject({ status: "PROCESSED", userId: DEMO_USER_ID });
    const row = await db.adminAuditLog.findFirstOrThrow({ where: { adminId: actor.id, action: "billing_event.rerun" } });
    expect(row).toMatchObject({ targetType: "user", targetId: DEMO_USER_ID, result: "ok" });

    await expect(
      rerunBillingEvent(actor, { eventId: "bev_demo_failed", eventUserId: DEMO_USER_ID, forUserId: DEMO_USER_ID, reason: "wrong one" })
    ).rejects.toMatchObject({ code: "event_already_matched" });
  });

  it("needs billing.manage and a reason; nothing is sent otherwise", async () => {
    const { actor: finance } = await staff(["finance"]);
    await expect(rerunBillingEvent(finance, { eventId: "bev_demo_failed", reason: "please re-run" })).rejects.toMatchObject({
      code: "forbidden",
    });
    const { actor } = await staff(["billing"]);
    await expect(rerunBillingEvent(actor, { eventId: "bev_demo_failed", reason: " " })).rejects.toMatchObject({ code: "invalid" });
    await expect(rerunBillingEvent(actor, { eventId: "bev_demo_failed", forUserId: "a b", reason: "please re-run" })).rejects.toMatchObject({
      code: "not_found",
    });
    expect(fakeKlecx.requests).toHaveLength(0);
  });

  it("a FAILED event is re-run; a retry with the same key answers the first result", async () => {
    const { actor } = await staff(["billing"]);
    const first = await rerunBillingEvent(actor, { eventId: "bev_demo_failed", eventUserId: DEMO_USER_ID, reason: "handler fixed", idempotencyKey: "k1" });
    expect(first.status).toBe("PROCESSED");
    const again = await rerunBillingEvent(actor, { eventId: "bev_demo_failed", eventUserId: DEMO_USER_ID, reason: "handler fixed", idempotencyKey: "k1" });
    expect(again.message).toMatch(/Already re-run/);
  });
});
