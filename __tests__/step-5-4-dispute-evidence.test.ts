import { inflateRawSync } from "node:zlib";
import { db } from "@/server/db/client";
import { resetDb } from "@/test-utils/db";
import { staff } from "@/test-utils/actors";
import { resetEnvForTests } from "@/server/env";
import {
  fakeKlecx,
  DEMO_DISPUTED_USER_ID,
  DEMO_USER_ID,
} from "@/server/klecx/fake";
import { getDisputeEvidence } from "@/server/services/subscriptions";
import { findKlecxRoute } from "@/lib/klecx/routes";
import { ROUTE_PERMISSIONS } from "@/lib/permissions/routes";
import { buildDisputeEvidenceZip } from "@/lib/billing/dispute-evidence-pack";

/**
 * Guide Step 5.4 — Dispute evidence pack (`ADMIN_CONSOLE.md` §2), against the
 * fake Klecx.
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

/** Minimal PKZIP reader to verify every entry in our generated ZIP inflates cleanly. */
function readZipEntries(zip: Uint8Array): Map<string, string> {
  const buf = Buffer.from(zip);
  const out = new Map<string, string>();
  let offset = 0;
  while (offset + 4 <= buf.length && buf.readUInt32LE(offset) === 0x04034b50) {
    const compSize = buf.readUInt32LE(offset + 18);
    const nameLen = buf.readUInt16LE(offset + 26);
    const extraLen = buf.readUInt16LE(offset + 28);
    const name = buf
      .subarray(offset + 30, offset + 30 + nameLen)
      .toString("utf8");
    const dataStart = offset + 30 + nameLen + extraLen;
    const compressed = buf.subarray(dataStart, dataStart + compSize);
    out.set(name, inflateRawSync(compressed).toString("utf8"));
    offset = dataStart + compSize;
  }
  return out;
}

describe("Step 5.4 — routes and permissions", () => {
  it("lists the Klecx route and backoffice download route with billing.read", () => {
    expect(
      findKlecxRoute("GET", "/api/v1/admin/subscriptions/s1/dispute-evidence")
        ?.permission
    ).toBe("billing.read");
    expect(ROUTE_PERMISSIONS["/api/subscriptions/[id]/dispute-evidence"]).toBe(
      "billing.read"
    );
  });

  it("refuses admins without billing.read before calling Klecx, and audits the refusal", async () => {
    const { actor, admin } = await staff(["operations"]);
    await expect(
      getDisputeEvidence(actor, "subr_demo_disputed", {
        userId: DEMO_DISPUTED_USER_ID,
      })
    ).rejects.toMatchObject({ code: "forbidden" });
    expect(fakeKlecx.requests).toHaveLength(0);

    const row = await db.adminAuditLog.findFirst({
      where: {
        adminId: admin.id,
        action: "subscription.dispute_evidence_downloaded",
      },
      orderBy: { createdAt: "desc" },
    });
    expect(row?.result).toBe("refused");
  });
});

describe("Step 5.4 — evidence download, IP reveal gating, audit and ZIP", () => {
  it("downloads evidence without IPs by default and audits in both apps", async () => {
    const { actor, admin } = await staff(["billing"]);
    const evidence = await getDisputeEvidence(actor, "subr_demo_disputed", {
      userId: DEMO_DISPUTED_USER_ID,
    });

    expect(evidence.subscription.id).toBe("subr_demo_disputed");
    expect(evidence.subscription.status).toBe("DISPUTED");
    expect(evidence.terms.version).toBe("2026-11-24");
    expect(evidence.consents.length).toBeGreaterThanOrEqual(1);
    expect(evidence.billingEvents.length).toBeGreaterThanOrEqual(2);
    expect(evidence.creditLedger.length).toBeGreaterThanOrEqual(1);
    expect(evidence.usage.totalCalls).toBeGreaterThanOrEqual(1);
    expect(evidence.ipsIncluded).toBe(false);
    expect(evidence.ipRevealApprovalId).toBeNull();
    expect(evidence.signIns.every((s) => s.ipAddress === null)).toBe(true);

    // Audited in backoffice admin_audit_log.
    const auditRow = await db.adminAuditLog.findFirst({
      where: {
        adminId: admin.id,
        action: "subscription.dispute_evidence_downloaded",
      },
      orderBy: { createdAt: "desc" },
    });
    expect(auditRow).not.toBeNull();
    expect(auditRow!.result).toBe("ok");
    expect(auditRow!.targetId).toBe(DEMO_DISPUTED_USER_ID);
    expect((auditRow!.metadata as Record<string, unknown>).ipsIncluded).toBe(
      false
    );

    // ZIP contains all expected files and omits ip_address column when ipsIncluded is false.
    const zip = buildDisputeEvidenceZip(evidence);
    const files = readZipEntries(zip);
    expect([...files.keys()].sort()).toEqual([
      "README.txt",
      "billing-events.json",
      "credit-ledger.csv",
      "evidence.json",
      "sign-ins.csv",
      "usage-summary.json",
    ]);
    expect(files.get("README.txt")).toContain("Klecx Dispute Evidence Pack");
    expect(files.get("sign-ins.csv")).not.toContain("ip_address");
  });

  it("includes sign-in IP addresses only while an approved, unexpired IP reveal exists for that person", async () => {
    const { actor, admin } = await staff(["owner"]);
    const { admin: approver } = await staff(["admin"]);

    // Seed an IP on the demo disputed user so we can verify it is withheld vs revealed.
    fakeKlecx.addUser({
      id: "usr_dispute_ip_test",
      sessions: [
        {
          ipAddress: "203.0.113.77",
          userAgent: "Chrome",
          deviceLabel: "Chrome on macOS",
          country: "NG",
          client: "web",
          createdAt: new Date().toISOString(),
          lastActiveAt: new Date().toISOString(),
          expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
          active: true,
        },
      ],
    });
    fakeKlecx.addSubscription({
      id: "subr_dispute_ip",
      userId: "usr_dispute_ip_test",
      plan: "PRO",
      interval: "month",
      status: "DISPUTED",
      disputedAt: new Date().toISOString(),
    });

    // 1. Without an approval → IPs omitted.
    const before = await getDisputeEvidence(actor, "subr_dispute_ip", {
      userId: "usr_dispute_ip_test",
    });
    expect(before.ipsIncluded).toBe(false);
    expect(before.signIns[0]?.ipAddress).toBeNull();

    // 2. Approval for a DIFFERENT user → IPs still omitted.
    await db.approvalRequest.create({
      data: {
        kind: "ip_reveal",
        requesterId: admin.id,
        targetUserId: DEMO_USER_ID,
        payload: {},
        reason: "unrelated reveal",
        status: "APPROVED",
        deciderId: approver.id,
        decidedAt: new Date(),
        expiresAt: new Date(Date.now() + 86_400_000),
        validUntil: new Date(Date.now() + 3_600_000),
      },
    });
    const otherUser = await getDisputeEvidence(actor, "subr_dispute_ip", {
      userId: "usr_dispute_ip_test",
    });
    expect(otherUser.ipsIncluded).toBe(false);
    expect(otherUser.signIns[0]?.ipAddress).toBeNull();

    // 3. Approved, unexpired ip_reveal for this exact user → IPs included + audited.
    const approval = await db.approvalRequest.create({
      data: {
        kind: "ip_reveal",
        requesterId: admin.id,
        targetUserId: "usr_dispute_ip_test",
        payload: {},
        reason: "Creem dispute evidence",
        status: "APPROVED",
        deciderId: approver.id,
        decidedAt: new Date(),
        expiresAt: new Date(Date.now() + 86_400_000),
        validUntil: new Date(Date.now() + 3_600_000),
      },
    });
    const withIp = await getDisputeEvidence(actor, "subr_dispute_ip", {
      userId: "usr_dispute_ip_test",
    });
    expect(withIp.ipsIncluded).toBe(true);
    expect(withIp.ipRevealApprovalId).toBe(approval.id);
    expect(withIp.signIns[0]?.ipAddress).toBe("203.0.113.77");

    const zip = buildDisputeEvidenceZip(withIp);
    const files = readZipEntries(zip);
    expect(files.get("sign-ins.csv")).toContain("ip_address");
    expect(files.get("sign-ins.csv")).toContain("203.0.113.77");

    const auditRow = await db.adminAuditLog.findFirst({
      where: {
        adminId: admin.id,
        action: "subscription.dispute_evidence_downloaded",
        targetId: "usr_dispute_ip_test",
      },
      orderBy: { createdAt: "desc" },
    });
    expect((auditRow!.metadata as Record<string, unknown>).ipsIncluded).toBe(
      true
    );
    expect((auditRow!.metadata as Record<string, unknown>).approvalId).toBe(
      approval.id
    );
  });

  it("forwards paymentId and propagates 404 when unknown", async () => {
    const { actor } = await staff(["billing"]);
    const ok = await getDisputeEvidence(actor, "subr_demo_disputed", {
      userId: DEMO_DISPUTED_USER_ID,
      paymentId: "tx_demo_subr_demo_disputed",
    });
    expect(ok.payment.transactionId).toBe("tx_demo_subr_demo_disputed");

    await expect(
      getDisputeEvidence(actor, "subr_demo_disputed", {
        userId: DEMO_DISPUTED_USER_ID,
        paymentId: "tx_nonexistent",
      })
    ).rejects.toMatchObject({ status: 404, code: "not_found" });
  });
});
