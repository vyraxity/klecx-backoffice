import { db } from "@/server/db/client";
import { resetDb } from "@/test-utils/db";
import { makeActor, staff } from "@/test-utils/actors";
import { resetMemoryLimits } from "@/server/rate-limit";
import { testOutbox } from "@/server/email/send";
import { getAdminAccess } from "@/server/authz/permissions";
import {
  answerOwnershipOffer,
  cancelOwnershipOffer,
  offerOwnership,
  pendingOwnershipTransfer,
} from "@/server/services/ownership";
import {
  activeIpReveal,
  consumeApproval,
  decideApproval,
  listApprovals,
  requestApproval,
} from "@/server/services/approvals";

beforeEach(async () => {
  await resetDb();
  resetMemoryLimits();
  testOutbox.length = 0;
});

afterAll(async () => {
  await db.$disconnect();
});

describe("ownership transfer", () => {
  it("needs the Owner's offer and the recipient's acceptance, both with step-up; the old Owner becomes an Admin", async () => {
    const { actor: owner } = await staff(["owner"]);
    const { admin: next } = await staff(["admin"], { stepUp: false });
    const { id } = await offerOwnership(owner, {
      toId: next.id,
      reason: "Handing over",
    });
    expect(testOutbox.map((m) => m.subject)).toEqual([
      "You're offered ownership of Klecx Backoffice",
    ]);
    // Nothing changes until the recipient accepts.
    expect((await getAdminAccess(owner.id)).isOwner).toBe(true);

    const noStepUp = await makeActor(next.id, { stepUp: false });
    await expect(
      answerOwnershipOffer(noStepUp, { transferId: id, accept: true })
    ).rejects.toMatchObject({
      code: "step_up_required",
    });
    const recipient = await makeActor(next.id);
    await answerOwnershipOffer(recipient, { transferId: id, accept: true });

    expect(await getAdminAccess(next.id)).toMatchObject({
      isOwner: true,
      roleKeys: ["owner"],
    });
    expect(await getAdminAccess(owner.id)).toMatchObject({
      isOwner: false,
      roleKeys: ["admin"],
    });
    expect(await db.adminRole.count({ where: { roleId: "owner" } })).toBe(1);
    expect(await pendingOwnershipTransfer()).toBeNull();
    const actions = (
      await db.adminAuditLog.findMany({ orderBy: { id: "asc" } })
    ).map((r) => r.action);
    expect(actions).toEqual([
      "ownership.transfer_offered",
      "ownership.transfer_accepted",
    ]);
  });

  it("an Admin can't transfer ownership", async () => {
    const { actor: admin } = await staff(["admin"]);
    const { admin: other } = await staff(["admin"]);
    await staff(["owner"]);
    await expect(
      offerOwnership(admin, { toId: other.id, reason: "r" })
    ).rejects.toMatchObject({ code: "forbidden" });
  });

  it("the offer goes only to an active Admin, needs the Owner's step-up, and only the recipient can answer it", async () => {
    const { admin: o } = await staff(["owner"]);
    const owner = await makeActor(o.id, { stepUp: false });
    const { admin: support } = await staff(["support"]);
    const { admin: admin } = await staff(["admin"]);
    await expect(
      offerOwnership(owner, { toId: admin.id, reason: "r" })
    ).rejects.toMatchObject({ code: "step_up_required" });
    const fresh = await makeActor(o.id);
    await expect(
      offerOwnership(fresh, { toId: support.id, reason: "r" })
    ).rejects.toMatchObject({ code: "invalid" });
    await expect(
      offerOwnership(fresh, { toId: o.id, reason: "r" })
    ).rejects.toMatchObject({ code: "not_on_self" });
    const { id } = await offerOwnership(fresh, { toId: admin.id, reason: "r" });
    const stranger = (await staff(["admin"])).actor;
    await expect(
      answerOwnershipOffer(stranger, { transferId: id, accept: true })
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("declined, canceled or expired offers change nothing", async () => {
    const { actor: owner } = await staff(["owner"]);
    const { admin: a } = await staff(["admin"]);
    const recipient = await makeActor(a.id);

    const first = await offerOwnership(owner, { toId: a.id, reason: "r" });
    await answerOwnershipOffer(recipient, {
      transferId: first.id,
      accept: false,
    });
    await expect(
      answerOwnershipOffer(recipient, { transferId: first.id, accept: true })
    ).rejects.toMatchObject({
      code: "conflict",
    });

    const second = await offerOwnership(owner, { toId: a.id, reason: "r" });
    await cancelOwnershipOffer(owner, second.id);
    await expect(
      answerOwnershipOffer(recipient, { transferId: second.id, accept: true })
    ).rejects.toMatchObject({
      code: "conflict",
    });

    const third = await offerOwnership(owner, { toId: a.id, reason: "r" });
    await db.ownershipTransfer.update({
      where: { id: third.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await expect(
      answerOwnershipOffer(recipient, { transferId: third.id, accept: true })
    ).rejects.toMatchObject({
      code: "conflict",
    });
    expect((await getAdminAccess(owner.id)).isOwner).toBe(true);
    expect((await getAdminAccess(a.id)).isOwner).toBe(false);
  });
});

describe("four eyes", () => {
  it("credit adjustment: requested, decided by someone else, used once", async () => {
    const { actor: support } = await staff(["support"], {
      email: "support@example.com",
    });
    const { actor: billing } = await staff(["billing"], {
      email: "billing@example.com",
    });
    const { actor: admin } = await staff(["admin"], {
      email: "admin@example.com",
    });
    const { actor: owner } = await staff(["owner"], {
      email: "owner@example.com",
    });

    const req = await requestApproval(support, {
      kind: "credit_adjustment",
      targetUserId: "klecx_user_1",
      payload: { delta: 1200, category: "goodwill" },
      reason: "Lost answers in an outage",
    });
    // Everyone who could decide is emailed: approvals.decide + credits.adjust (Owner, Admin), never the requester.
    expect(testOutbox.map((m) => m.to).sort()).toEqual([
      "admin@example.com",
      "owner@example.com",
    ]);
    expect(testOutbox[0]!.text).not.toContain("klecx_user_1");

    // Nobody decides their own request; Billing lacks approvals.decide.
    await expect(
      decideApproval(support, { approvalId: req.id, decision: "approve" })
    ).rejects.toMatchObject({
      code: "forbidden",
    });
    await expect(
      decideApproval(billing, { approvalId: req.id, decision: "approve" })
    ).rejects.toMatchObject({
      code: "forbidden",
    });
    expect(
      (await listApprovals(admin.access, "pending")).map((r) => r.id)
    ).toEqual([req.id]);
    expect(await listApprovals(support.access, "pending")).toEqual([]);
    expect(
      (await listApprovals(support.access, "mine")).map((r) => r.id)
    ).toEqual([req.id]);

    await expect(
      decideApproval(admin, { approvalId: req.id, decision: "refuse" })
    ).rejects.toMatchObject({
      code: "invalid",
    });
    await decideApproval(admin, {
      approvalId: req.id,
      decision: "approve",
      note: "OK",
    });
    await expect(
      decideApproval(owner, { approvalId: req.id, decision: "approve" })
    ).rejects.toMatchObject({
      code: "conflict",
    });

    // Only the requester or the approver runs it, once, with the approved values.
    await expect(
      db.$transaction((tx) =>
        consumeApproval(tx, owner, {
          approvalId: req.id,
          kind: "credit_adjustment",
          targetUserId: "klecx_user_1",
        })
      )
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      db.$transaction((tx) =>
        consumeApproval(tx, support, {
          approvalId: req.id,
          kind: "credit_adjustment",
          targetUserId: "other",
        })
      )
    ).rejects.toMatchObject({ code: "not_found" });
    const payload = await db.$transaction((tx) =>
      consumeApproval(tx, support, {
        approvalId: req.id,
        kind: "credit_adjustment",
        targetUserId: "klecx_user_1",
      })
    );
    expect(payload).toEqual({ delta: 1200, category: "goodwill" });
    await expect(
      db.$transaction((tx) =>
        consumeApproval(tx, admin, {
          approvalId: req.id,
          kind: "credit_adjustment",
          targetUserId: "klecx_user_1",
        })
      )
    ).rejects.toMatchObject({ code: "conflict" });
    expect(
      await db.approvalRequest.findUniqueOrThrow({ where: { id: req.id } })
    ).toMatchObject({
      status: "EXECUTED",
      executedById: support.id,
      deciderId: admin.id,
    });
  });

  it("the Owner can't approve their own request either", async () => {
    const { actor: owner } = await staff(["owner"]);
    const req = await requestApproval(owner, {
      kind: "ip_reveal",
      targetUserId: "u1",
      payload: {},
      reason: "Takeover check",
    });
    await expect(
      decideApproval(owner, { approvalId: req.id, decision: "approve" })
    ).rejects.toMatchObject({
      code: "not_on_self",
    });
  });

  it("IP reveal: only the Owner or an Admin approves; it lasts an hour, for the requester only", async () => {
    const { actor: requester } = await staff(["admin"]);
    const { actor: owner } = await staff(["owner"]);
    const { admin: custom } = await staff([]);
    // A custom role with approvals.decide isn't enough for IP reveals.
    const role = await db.role.create({
      data: {
        key: "custom_deciders",
        name: "Deciders",
        permissions: ["approvals.decide", "credits.adjust"],
        creditAdjustLimit: 100,
      },
    });
    await db.adminRole.create({
      data: { adminId: custom.id, roleId: role.id },
    });
    const decider = await makeActor(custom.id);

    const req = await requestApproval(requester, {
      kind: "ip_reveal",
      targetUserId: "u1",
      payload: {},
      reason: "Dispute",
    });
    await expect(
      decideApproval(decider, { approvalId: req.id, decision: "approve" })
    ).rejects.toMatchObject({
      code: "forbidden",
    });
    expect(await activeIpReveal(requester.id, "u1")).toBeNull();
    await decideApproval(owner, { approvalId: req.id, decision: "approve" });
    const reveal = await activeIpReveal(requester.id, "u1");
    expect(reveal).not.toBeNull();
    const minutes = (reveal!.validUntil!.getTime() - Date.now()) / 60000;
    expect(minutes).toBeGreaterThan(59);
    expect(minutes).toBeLessThanOrEqual(60);
    expect(await activeIpReveal(owner.id, "u1")).toBeNull();
    expect(await activeIpReveal(requester.id, "u2")).toBeNull();
    await expect(
      db.$transaction((tx) =>
        consumeApproval(tx, requester, {
          approvalId: req.id,
          kind: "ip_reveal",
          targetUserId: "u1",
        })
      )
    ).rejects.toMatchObject({ code: "invalid" });
  });

  it("requests expire after 24 hours unanswered", async () => {
    const { actor: requester } = await staff(["support"]);
    const { actor: admin } = await staff(["admin"]);
    const req = await requestApproval(requester, {
      kind: "credit_adjustment",
      targetUserId: "u1",
      payload: { delta: 900 },
      reason: "r",
    });
    await db.approvalRequest.update({
      where: { id: req.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await expect(
      decideApproval(admin, { approvalId: req.id, decision: "approve" })
    ).rejects.toMatchObject({
      code: "conflict",
    });
    expect(
      (await db.approvalRequest.findUniqueOrThrow({ where: { id: req.id } }))
        .status
    ).toBe("EXPIRED");
  });

  it("an approved adjustment not run within 24 hours can't be used", async () => {
    const { actor: requester } = await staff(["support"]);
    const { actor: admin } = await staff(["admin"]);
    const req = await requestApproval(requester, {
      kind: "credit_adjustment",
      targetUserId: "u1",
      payload: { delta: 900 },
      reason: "r",
    });
    await decideApproval(admin, { approvalId: req.id, decision: "approve" });
    await db.approvalRequest.update({
      where: { id: req.id },
      data: { validUntil: new Date(Date.now() - 1000) },
    });
    await expect(
      db.$transaction((tx) =>
        consumeApproval(tx, requester, {
          approvalId: req.id,
          kind: "credit_adjustment",
          targetUserId: "u1",
        })
      )
    ).rejects.toMatchObject({ code: "conflict" });
  });

  it("a payload holds ids and numbers only", async () => {
    const { actor } = await staff(["support"]);
    await expect(
      requestApproval(actor, {
        kind: "credit_adjustment",
        targetUserId: "u1",
        payload: { note: "free text here" },
        reason: "r",
      })
    ).rejects.toMatchObject({ code: "invalid" });
  });

  it("deciding needs step-up", async () => {
    const { actor: requester } = await staff(["support"]);
    const { admin } = await staff(["admin"]);
    const req = await requestApproval(requester, {
      kind: "credit_adjustment",
      targetUserId: "u1",
      payload: { delta: 900 },
      reason: "r",
    });
    const stale = await makeActor(admin.id, { stepUp: false });
    await expect(
      decideApproval(stale, { approvalId: req.id, decision: "approve" })
    ).rejects.toMatchObject({
      code: "step_up_required",
    });
  });
});
