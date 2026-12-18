import { db } from "@/server/db/client";
import { resetDb } from "@/test-utils/db";
import { staff } from "@/test-utils/actors";
import { resetEnvForTests } from "@/server/env";
import { fakeKlecx } from "@/server/klecx/fake";
import {
  getAlertThresholds,
  listAlerts,
  runAlertAction,
  runAlertChecksNow,
  sendTestError,
  updateAlertThresholds,
} from "@/server/services/alerts";
import { findKlecxRoute } from "@/lib/klecx/routes";
import { navFor } from "@/lib/permissions/nav";
import { ROUTE_PERMISSIONS } from "@/lib/permissions/routes";
import { buildThresholdPatch, fieldValue, THRESHOLD_FIELDS } from "@/lib/alerts/thresholds";
import { getAlertKind, resolveAlertLinks } from "@/lib/alerts/kinds";
import { fakeMonitoringThresholds } from "@/server/klecx/fake-monitoring";

/**
 * Guide Step 6.3 — Operations → Alerts, against the fake Klecx (demo alerts:
 * an open account cost spike on `usr_demo`, an open critical webhook alert and
 * a cleared failed job).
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

describe("Step 6.3 — routes and navigation", () => {
  it("lists the Klecx routes with their permissions", () => {
    expect(findKlecxRoute("GET", "/api/v1/admin/alerts")?.permission).toBe("alerts.read");
    expect(findKlecxRoute("POST", "/api/v1/admin/alerts/a1/acknowledge")?.permission).toBe("alerts.manage");
    expect(findKlecxRoute("POST", "/api/v1/admin/alerts/a1/snooze")?.permission).toBe("alerts.manage");
    expect(findKlecxRoute("POST", "/api/v1/admin/alerts/run")?.permission).toBe("alerts.manage");
  });

  it("the pages need alerts.read; Alerts shows in Operations only with it", () => {
    expect(ROUTE_PERMISSIONS["/operations/alerts"]).toBe("alerts.read");
    expect(ROUTE_PERMISSIONS["/operations/alerts/thresholds"]).toBe("alerts.read");
    const shown = (perms: string[]) =>
      navFor(perms).find((g) => g.group === "Operations")?.items.some((i) => i.href === "/operations/alerts") ?? false;
    expect(shown(["alerts.read"])).toBe(true);
    expect(shown(["features.read"])).toBe(false);
  });

  it("the registry links job and billing alerts to their pages, filtered by permission", () => {
    expect(resolveAlertLinks("job_failed:send-emails", { job: "send-emails" }).map((l) => l.href)).toEqual(["/operations/jobs"]);
    expect(resolveAlertLinks("webhook_failures", {}, new Set(["billing.read"])).map((l) => l.href)).toEqual(["/billing/events"]);
    expect(resolveAlertLinks("billing_drift", {}, new Set(["alerts.read"]))).toEqual([]);
    expect(getAlertKind("budget_exceeded:2026-12")?.severity).toBe("warning");
  });
});

describe("Step 6.3 — the inbox", () => {
  it("lists by state with counts; acknowledged names the admin from this database", async () => {
    const { actor } = await staff(["operations"]);
    const open = await listAlerts(actor);
    expect(open.counts).toEqual({ open: 2, acknowledged: 0, snoozed: 0, cleared: 1 });
    expect(open.items.map((a) => a.id).sort()).toEqual(["alert_demo_account_cost", "alert_demo_webhooks"]);
    expect(fakeKlecx.requests.at(-1)?.path).toBe("/api/v1/admin/alerts?state=open");

    await runAlertAction(actor, { kind: "acknowledge", alertId: "alert_demo_webhooks", alertKey: "webhook_failures", note: "re-running the event" });
    const acked = await listAlerts(actor, { state: "acknowledged" });
    expect(acked.items[0]).toMatchObject({ id: "alert_demo_webhooks", ackNote: "re-running the event", acknowledgedByAdminId: actor.id });
    expect(acked.items[0]!.acknowledgedByName).toBeTruthy();
    expect((await listAlerts(actor, { state: "cleared" })).items.map((a) => a.id)).toEqual(["alert_demo_job"]);
  });

  it("refused without alerts.read, before anything is sent (audited)", async () => {
    const { actor } = await staff(["support"]);
    await expect(listAlerts(actor)).rejects.toMatchObject({ code: "forbidden" });
    expect(fakeKlecx.requests).toHaveLength(0);
    expect(await db.adminAuditLog.count({ where: { action: "alert.listed", result: "refused" } })).toBe(1);
  });
});

describe("Step 6.3 — acknowledge and snooze", () => {
  it("acknowledge: the note goes to Klecx and into the token's reason; audited here", async () => {
    const { actor } = await staff(["operations"]);
    const r = await runAlertAction(actor, {
      kind: "acknowledge",
      alertId: "alert_demo_account_cost",
      alertKey: "account_cost_spike:usr_demo",
      note: "  asked the person  ",
      idempotencyKey: "idem-a1",
    });
    expect(r.message).toMatch(/Acknowledged: “Account daily cost spike”/);
    expect(fakeKlecx.alert("alert_demo_account_cost")).toMatchObject({ state: "acknowledged", ackNote: "asked the person" });
    const req = fakeKlecx.requests.at(-1)!;
    expect(req).toMatchObject({ method: "POST", path: "/api/v1/admin/alerts/alert_demo_account_cost/acknowledge", idempotencyKey: "idem-a1" });
    expect(req.claims?.reason).toBe("asked the person");
    const row = await db.adminAuditLog.findFirst({ where: { action: "alert.acknowledged" } });
    expect(row).toMatchObject({ result: "ok", targetType: "alert", targetId: "alert_demo_account_cost", permission: "alerts.manage" });

    // A cleared alert: Klecx refuses, audited as refused here.
    await expect(
      runAlertAction(actor, { kind: "acknowledge", alertId: "alert_demo_job", alertKey: "job_failed:send-emails", note: "late" })
    ).rejects.toMatchObject({ code: "alert_cleared" });
    expect(await db.adminAuditLog.count({ where: { action: "alert.acknowledged", result: "refused" } })).toBe(1);
  });

  it("snooze: hours and reason sent; 1–72 hours only", async () => {
    const { actor } = await staff(["operations"]);
    const before = Date.now();
    const r = await runAlertAction(actor, { kind: "snooze", alertId: "alert_demo_webhooks", alertKey: "webhook_failures", hours: 24, reason: "Creem incident" });
    expect(r.message).toMatch(/^Snoozed until /);
    const a = fakeKlecx.alert("alert_demo_webhooks")!;
    expect(a).toMatchObject({ state: "snoozed", snoozeReason: "Creem incident", snoozedByAdminId: actor.id });
    expect(new Date(a.snoozedUntil!).getTime()).toBeGreaterThanOrEqual(before + 24 * 3600_000);
    expect(await db.adminAuditLog.findFirst({ where: { action: "alert.snoozed" } })).toMatchObject({ result: "ok", metadata: expect.objectContaining({ hours: 24 }) });

    await expect(
      runAlertAction(actor, { kind: "snooze", alertId: "alert_demo_webhooks", alertKey: "webhook_failures", hours: 73, reason: "too long" })
    ).rejects.toMatchObject({ code: "invalid" });
  });

  it("refused without alerts.manage, with a short note or a bad id, before anything is sent", async () => {
    const { actor: reader } = await staff(["support"]);
    await expect(
      runAlertAction(reader, { kind: "acknowledge", alertId: "alert_demo_webhooks", alertKey: "webhook_failures", note: "seen it" })
    ).rejects.toMatchObject({ code: "forbidden" });
    const { actor } = await staff(["operations"]);
    await expect(
      runAlertAction(actor, { kind: "acknowledge", alertId: "alert_demo_webhooks", alertKey: "webhook_failures", note: "x" })
    ).rejects.toMatchObject({ code: "invalid" });
    await expect(
      runAlertAction(actor, { kind: "snooze", alertId: "../x", alertKey: "webhook_failures", hours: 1, reason: "known" })
    ).rejects.toMatchObject({ code: "not_found" });
    expect(fakeKlecx.requests).toHaveLength(0);
  });
});

describe("Step 6.3 — run checks, test error", () => {
  it("run checks now reports what fires; audited", async () => {
    const { actor } = await staff(["operations"]);
    const r = await runAlertChecksNow(actor, "after the fix");
    expect(r.message).toMatch(/Checks ran: 2 alerts firing/);
    expect(await db.adminAuditLog.count({ where: { action: "alerts.checks_run", result: "ok" } })).toBe(1);
  });

  it("the test error comes back as Klecx's 500 with the request id to look for", async () => {
    const { actor } = await staff(["operations"]);
    const r = await sendTestError(actor, "monthly drill");
    expect(r.message).toMatch(/Klecx answered 500 as expected\. In Sentry, an issue “Monitoring test error \(admin drill\)”/);
    const req = fakeKlecx.requests.at(-1)!;
    expect(r.message).toContain(String(req.requestId ?? ""));
    expect(await db.adminAuditLog.count({ where: { action: "alerts.test_error_sent" } })).toBe(1);
  });
});

describe("Step 6.3 — thresholds", () => {
  it("form values ↔ Klecx's values: shares as percentages, only changed fields, per-plan costs together", () => {
    const current = fakeMonitoringThresholds().thresholds;
    const failure = THRESHOLD_FIELDS.find((f) => f.key === "providerFailureRate")!;
    expect(fieldValue(current, failure)).toBe(25);
    expect(buildThresholdPatch(current, { providerFailureRate: 25, stuckMinutes: 15 })).toEqual({});
    expect(buildThresholdPatch(current, { providerFailureRate: 40, "accountCostUsd.PRO": 12 })).toEqual({
      providerFailureRate: 0.4,
      accountCostUsd: { FREE: 2, LITE: 2, STANDARD: 5, PRO: 12 },
    });
    expect(() => buildThresholdPatch(current, { limitAbuseDays: 8 })).toThrow(/Days hitting a plan limit/);
    expect(() => buildThresholdPatch(current, { stuckMinutes: 1.5 })).toThrow(/whole number/);
  });

  it("saving sends only what changed with the reason; audited; refused without alerts.manage", async () => {
    const { actor } = await staff(["operations"]);
    const r = await updateAlertThresholds(actor, { values: { costDailySpikeMultiplier: 4, stuckMinutes: 15 }, reason: "fewer false spikes" });
    expect(r.changed).toEqual(["costDailySpikeMultiplier"]);
    expect((await getAlertThresholds(actor)).thresholds.costDailySpikeMultiplier).toBe(4);
    const put = fakeKlecx.requests.find((q) => q.method === "PUT")!;
    expect(put.claims?.reason).toBe("fewer false spikes");
    expect(await db.adminAuditLog.count({ where: { action: "alert_thresholds.updated", result: "ok" } })).toBe(1);

    expect((await updateAlertThresholds(actor, { values: { costDailySpikeMultiplier: 4 }, reason: "no-op" })).message).toBe("Nothing changed.");
    await expect(updateAlertThresholds(actor, { values: { limitAbuseDays: 9 }, reason: "bad" })).rejects.toMatchObject({ code: "invalid" });

    const { actor: reader } = await staff(["support"]);
    await expect(updateAlertThresholds(reader, { values: { stuckMinutes: 20 }, reason: "nope" })).rejects.toMatchObject({ code: "forbidden" });
  });
});
