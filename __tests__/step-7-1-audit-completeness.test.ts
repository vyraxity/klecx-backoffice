import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { db } from "@/server/db/client";
import { resetDb } from "@/test-utils/db";
import { makeActor, makeAdmin, staff } from "@/test-utils/actors";
import { resetEnvForTests } from "@/server/env";
import { resetMemoryLimits } from "@/server/rate-limit";
import { fakeKlecx, DEMO_DELETED_USER_ID } from "@/server/klecx/fake";
import { setCloudinaryFetchForTests } from "@/server/cloudinary/usage";
import { addFakeSpeechCacheEntry } from "@/server/klecx/fake-speech-cache";
import type { Actor } from "@/server/authz/permissions";
import { runAdminAction, type ActionResult } from "@/server/authz/actions";

/**
 * Guide Step 7.1 — every write is audited (A7 rule 5).
 *
 * `runAdminAction()` (every console server action goes through it, checked by
 * Step 1.3's route test) fails, in tests, an action that succeeded without an
 * `admin_audit_log` row for its request. This file runs **every exported
 * console server action** once, successfully, against the fake Klecx, and
 * fails when an action has no scenario here.
 */

let current: Actor;
jest.mock("@/server/authz/permissions", () => {
  const actual = jest.requireActual("@/server/authz/permissions");
  // A fresh request id per call, as a real server action gets.
  return { ...actual, actorFor: jest.fn(async () => ({ ...current, requestId: randomUUID() })) };
});
jest.mock("next/cache", () => ({ revalidatePath: jest.fn(), revalidateTag: jest.fn() }));

/* eslint-disable @typescript-eslint/no-require-imports */
const A = {
  admins: require("@/app/(console)/admins/actions"),
  costs: require("@/app/(console)/costs/actions"),
  account: require("@/app/(console)/account/actions"),
  approvals: require("@/app/(console)/approvals/actions"),
  billing: require("@/app/(console)/billing/actions"),
  drift: require("@/app/(console)/billing/drift/actions"),
  ticket: require("@/app/(console)/support/[ticketId]/actions"),
  jobs: require("@/app/(console)/operations/jobs/actions"),
  features: require("@/app/(console)/operations/features/actions"),
  alerts: require("@/app/(console)/operations/alerts/actions"),
  speech: require("@/app/(console)/operations/speech-cache/actions"),
  roles: require("@/app/(console)/roles/actions"),
  person: require("@/app/(console)/people/[userId]/actions"),
  accountActions: require("@/app/(console)/people/[userId]/account-actions"),
  credits: require("@/app/(console)/people/[userId]/credit-actions"),
  recovery: require("@/app/(console)/people/[userId]/recovery-actions"),
  blocked: require("@/app/(console)/people/blocked-domains/actions"),
  graces: require("@/app/(console)/people/member-limit-graces/actions"),
  deletions: require("@/app/(console)/people/deletions/actions"),
};
/* eslint-enable @typescript-eslint/no-require-imports */

/** Actions that change nothing of their own (sign-out, keep-alive, step-up: audited by the auth flows). */
const WITHOUT_SERVICE = new Set(["signOutAction", "keepAliveAction", "stepUpAction"]);

const ROOT = process.cwd();
function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : e.name.endsWith(".ts") && fs.readFileSync(p, "utf8").startsWith('"use server"') ? [p] : [];
  });
}
const exportedActions = walk(path.join(ROOT, "app", "(console)")).flatMap((f) =>
  [...fs.readFileSync(f, "utf8").matchAll(/export async function (\w+)/g)].map((m) => m[1]!)
);

const USER = "usr_demo";
const reason = "Step 7.1 audit check";
const idem = () => randomUUID();
const covered = new Set<string>();

async function expectAudited(name: string, run: () => Promise<ActionResult<unknown>>) {
  covered.add(name);
  const before = await db.adminAuditLog.count({ where: { adminId: current.id, result: "ok" } });
  const res = await run();
  if (!res.ok) throw new Error(`${name}: ${res.error} — ${res.message}`);
  // The guard in runAdminAction() already checked the row of this request;
  // count once more so this file says so on its own.
  expect(await db.adminAuditLog.count({ where: { adminId: current.id, result: "ok" } })).toBeGreaterThan(before);
  return res;
}

const saved = { ...process.env };

beforeAll(async () => {
  await resetDb();
  resetMemoryLimits();
  process.env.KLECX_FAKE = "true";
  resetEnvForTests();
  fakeKlecx.reset();
});

afterAll(async () => {
  process.env = saved;
  resetEnvForTests();
  setCloudinaryFetchForTests(null);
  await db.$disconnect();
});

describe("Step 7.1 — the guard in runAdminAction()", () => {
  it("fails an action that wrote no audit row for its request", async () => {
    current = (await staff(["support"])).actor;
    const res = await runAdminAction(async () => "done");
    expect(res).toMatchObject({ ok: false, error: "unexpected" });
  });

  it("passes an action that wrote one", async () => {
    current = (await staff(["support"])).actor;
    const res = await runAdminAction(async (actor) => {
      await db.adminAuditLog.create({
        data: { adminId: actor.id, action: "test.probe", result: "ok", requestId: actor.requestId },
      });
      return "done";
    });
    expect(res).toEqual({ ok: true, value: "done" });
  });

  it("an older row of the same admin doesn't count", async () => {
    current = (await staff(["support"])).actor;
    await db.adminAuditLog.create({
      data: { adminId: current.id, action: "test.earlier", result: "ok", requestId: "earlier-request" },
    });
    expect(await runAdminAction(async () => "done")).toMatchObject({ ok: false });
  });
});

describe("Step 7.1 — every console server action writes an audit row", () => {
  let owner: Actor;
  let adminRoleHolder: { id: string; email: string };

  beforeAll(async () => {
    const o = await staff(["owner"], { email: "owner@example.com" });
    owner = o.actor;
    adminRoleHolder = await makeAdmin({ roleKeys: ["admin"], email: "second@example.com" });
    current = owner;
  });

  it("admins and invitations", async () => {
    current = owner;
    const invite = await expectAudited("inviteAdminAction", () =>
      A.admins.inviteAdminAction({ email: "invited@example.com", roleIds: ["support"], reason })
    );
    expect(invite.ok).toBe(true);
    const invited = await db.admin.findUniqueOrThrow({ where: { email: "invited@example.com" } });
    await expectAudited("resendInvitationAction", () => A.admins.resendInvitationAction(invited.id, reason));
    await expectAudited("revokeInvitationAction", () => A.admins.revokeInvitationAction(invited.id, reason));

    const inv2 = await A.admins.inviteAdminAction({ email: "late@example.com", roleIds: ["support"], reason });
    expect(inv2.ok).toBe(true);
    const late = await db.admin.findUniqueOrThrow({ where: { email: "late@example.com" } });
    await db.adminInvitation.updateMany({ where: { adminId: late.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await expectAudited("renewInvitationAction", () => A.admins.renewInvitationAction(late.id, reason));

    const target = await makeAdmin({ roleKeys: ["support"] });
    await makeActor(target.id); // a session to end
    await expectAudited("setAdminRolesAction", () => A.admins.setAdminRolesAction(target.id, ["support", "billing"], reason));
    await expectAudited("endAdminSessionsAction", () => A.admins.endAdminSessionsAction(target.id, reason));
    await expectAudited("sendAdminPasswordLinkAction", () => A.admins.sendAdminPasswordLinkAction(target.id, reason));
    await expectAudited("resetAdminTwoFactorAction", () => A.admins.resetAdminTwoFactorAction(target.id, reason));
    await expectAudited("disableAdminAction", () => A.admins.disableAdminAction(target.id, reason));
    await expectAudited("enableAdminAction", () => A.admins.enableAdminAction(target.id, reason));
  });

  it("roles", async () => {
    current = owner;
    const input = {
      name: "Audit check role",
      permissions: ["users.read"],
      creditAdjustLimit: null,
      creditAdjustDailyLimit: null,
      reason,
    };
    await expectAudited("createRoleAction", () => A.roles.createRoleAction(input));
    const role = await db.role.findFirstOrThrow({ where: { name: "Audit check role" } });
    await expectAudited("updateRoleAction", () => A.roles.updateRoleAction(role.id, { ...input, description: "Edited" }));
  });

  it("costs", async () => {
    current = owner;
    await expectAudited("addCostEntryAction", () =>
      A.costs.addCostEntryAction({ vendor: "vercel", kind: "recurring", month: "2026-10", amountUsd: "20" })
    );
    const entry = await db.costEntry.findFirstOrThrow({ where: { vendorId: "vercel" } });
    await expectAudited("endRecurringCostAction", () => A.costs.endRecurringCostAction(entry.id, "2026-11", reason));
    await expectAudited("removeCostEntryAction", () => A.costs.removeCostEntryAction(entry.id, reason));
    await expectAudited("saveCostSettingsAction", () =>
      A.costs.saveCostSettingsAction({ effectiveFrom: "2026-12", creemFeePercent: "3.9", creemFeeFixedUsd: "0.40", reason })
    );
    await expectAudited("setVendorBudgetAction", () =>
      A.costs.setVendorBudgetAction({ vendor: "ai_provider", effectiveFrom: "2026-12", amountUsd: "500", reason })
    );
    await expectAudited("syncAiBudgetAction", () => A.costs.syncAiBudgetAction({ reason, idempotencyKey: idem() }));
    process.env.CLOUDINARY_USAGE_CLOUD_NAME = "demo";
    process.env.CLOUDINARY_USAGE_API_KEY = "12345";
    process.env.CLOUDINARY_USAGE_API_SECRET = "abcdef";
    resetEnvForTests();
    setCloudinaryFetchForTests(async () =>
      new Response(JSON.stringify({ credits: { usage: 1 }, storage: { usage: 1000 } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      })
    );
    await expectAudited("fetchCloudinaryUsageAction", () => A.costs.fetchCloudinaryUsageAction());
  });

  it("the person page: notes, IP reveal and approvals, account actions, credits, recovery", async () => {
    current = owner;
    await expectAudited("addNoteAction", () => A.person.addNoteAction(USER, "Called about billing."));
    const note = await db.userNote.findFirstOrThrow({ where: { klecxUserId: USER } });
    await expectAudited("editNoteAction", () => A.person.editNoteAction(note.id, "Called about billing (edited)."));

    // A reveal asked by the second Admin, decided by the Owner (nobody approves their own).
    current = await makeActor(adminRoleHolder.id);
    await expectAudited("requestIpRevealAction", () => A.person.requestIpRevealAction(USER, reason));
    const reveal = await db.approvalRequest.findFirstOrThrow({ where: { kind: "ip_reveal" } });
    current = owner;
    await expectAudited("decideApprovalAction", () => A.approvals.decideApprovalAction(reveal.id, "approve", "ok"));

    for (const req of [
      { kind: "suspend" },
      { kind: "unsuspend" },
      { kind: "freeze_credits" },
      { kind: "unfreeze_credits" },
      { kind: "reset_username_limit" },
      { kind: "rename_username", username: "renamed_person" },
      { kind: "reset_two_factor", identityCheck: "Matched the billing email and last payment" },
      { kind: "revoke_sessions" },
    ]) {
      await expectAudited("accountAction", () => A.accountActions.accountAction({ ...req, userId: USER, reason, idempotencyKey: idem() }));
    }

    await expectAudited("adjustCreditsAction", () =>
      A.credits.adjustCreditsAction({ userId: USER, delta: 10, category: "support_gesture", reason, idempotencyKey: idem() })
    );
    // Above the limit: a request, approved by someone else, then run.
    const big = await A.credits.adjustCreditsAction({ userId: USER, delta: 6000, category: "support_gesture", reason, idempotencyKey: idem() });
    expect(big.ok).toBe(true);
    const adj = await db.approvalRequest.findFirstOrThrow({ where: { kind: "credit_adjustment" } });
    current = await makeActor(adminRoleHolder.id);
    expect((await A.approvals.decideApprovalAction(adj.id, "approve", "ok")).ok).toBe(true);
    current = owner;
    await expectAudited("runApprovedAdjustmentAction", () => A.credits.runApprovedAdjustmentAction(adj.id));

    await expectAudited("changeEmailAction", () =>
      A.recovery.changeEmailAction(USER, { newEmail: "new.address@example.com", identityCheck: "Matched the last invoice", reason, idempotencyKey: idem() })
    );
    await expectAudited("sendPasswordLinkAction", () => A.recovery.sendPasswordLinkAction(USER, { reason, idempotencyKey: idem() }));
    await expectAudited("removeSignInMethodAction", () =>
      A.recovery.removeSignInMethodAction(USER, {
        provider: "google",
        identityCheck: "Matched the last invoice",
        sendPasswordLink: true,
        reason,
        idempotencyKey: idem(),
      })
    );
  });

  it("people lists: blocked domains, graces, deletions and exports", async () => {
    current = owner;
    await expectAudited("addBlockedDomainAction", () => A.blocked.addBlockedDomainAction({ domain: "audit-check.invalid", reason, idempotencyKey: idem() }));
    await expectAudited("removeBlockedDomainAction", () =>
      A.blocked.removeBlockedDomainAction({ domain: "audit-check.invalid", reason, idempotencyKey: idem() })
    );
    await expectAudited("memberLimitGraceAction", () =>
      A.graces.memberLimitGraceAction({ kind: "extend", userId: USER, days: 3, reason, idempotencyKey: idem() })
    );
    await expectAudited("deletionAction", () =>
      A.deletions.deletionAction({ kind: "rerun_export", userId: USER, exportId: "exp_demo_failed", reason, idempotencyKey: idem() })
    );
    await expectAudited("deletionAction", () =>
      A.deletions.deletionAction({ kind: "allow_extra_export", userId: USER, reason, idempotencyKey: idem() })
    );
    await expectAudited("deletionAction", () =>
      A.deletions.deletionAction({
        kind: "restore",
        userId: DEMO_DELETED_USER_ID,
        identityCheck: "Matched the account email",
        reason,
        idempotencyKey: idem(),
      })
    );
  });

  it("support tickets", async () => {
    current = owner;
    await expectAudited("setTicketStatusAction", () =>
      A.ticket.setTicketStatusAction("tkt_demo_bug", { status: "IN_PROGRESS", idempotencyKey: idem() })
    );
    await expectAudited("addTicketNoteAction", () => A.ticket.addTicketNoteAction("tkt_demo_bug", "Reproduced."));
    const note = await db.ticketNote.findFirstOrThrow({ where: { ticketId: "tkt_demo_bug" } });
    await expectAudited("editTicketNoteAction", () => A.ticket.editTicketNoteAction(note.id, "Reproduced on Safari."));
  });

  it("billing", async () => {
    current = owner;
    const sub = { userId: USER, subscriptionId: "subr_demo", reason };
    await expectAudited("subscriptionAction", () =>
      A.billing.subscriptionAction({ ...sub, kind: "refund_approval", amountCents: 499, note: "first purchase", idempotencyKey: idem() })
    );
    await expectAudited("subscriptionAction", () =>
      A.billing.subscriptionAction({
        ...sub,
        kind: "change_plan",
        plan: "PRO",
        interval: "month",
        proration: "none",
        creditsAction: "none",
        idempotencyKey: idem(),
      })
    );
    await expectAudited("subscriptionAction", () => A.billing.subscriptionAction({ ...sub, kind: "cancel", when: "period_end", idempotencyKey: idem() }));
    await expectAudited("subscriptionAction", () =>
      A.billing.subscriptionAction({
        userId: "usr_demo_disputed",
        subscriptionId: "subr_demo_disputed",
        reason,
        kind: "clear_dispute",
        status: "ACTIVE",
        idempotencyKey: idem(),
      })
    );
    await expectAudited("billingEventAction", () => A.billing.billingEventAction({ eventId: "bev_demo_failed", reason, idempotencyKey: idem() }));
    await expectAudited("billingDriftAction", () =>
      A.drift.billingDriftAction({ kind: "dismiss", driftId: "drift_demo", userId: USER, reason, idempotencyKey: idem() })
    );
  });

  it("operations", async () => {
    current = owner;
    await expectAudited("setFeatureSwitchAction", () =>
      A.features.setFeatureSwitchAction({ key: "documentReview", enabled: false, reason, idempotencyKey: idem() })
    );
    await expectAudited("alertAction", () =>
      A.alerts.alertAction({ kind: "acknowledge", alertId: "alert_demo_webhooks", alertKey: "webhook_failures", note: "Looking into it", idempotencyKey: idem() })
    );
    await expectAudited("alertAction", () =>
      A.alerts.alertAction({ kind: "snooze", alertId: "alert_demo_account_cost", alertKey: "account_cost_spike:usr_demo", hours: 2, reason, idempotencyKey: idem() })
    );
    await expectAudited("alertToolAction", () => A.alerts.alertToolAction({ kind: "run", reason }));
    await expectAudited("saveAlertThresholdsAction", () =>
      A.alerts.saveAlertThresholdsAction({ values: { costDailySpikeMultiplier: 4 }, reason, idempotencyKey: idem() })
    );
    await expectAudited("runJobAction", () => A.jobs.runJobAction({ job: "prune-job-runs", reason, idempotencyKey: idem() }));
    // A low-entropy key of the right shape (a real-looking one trips Gitleaks).
    const key = addFakeSpeechCacheEntry({ key: "a".repeat(32) + "b".repeat(32) }).key;
    await expectAudited("deleteSpeechCacheAction", () =>
      A.speech.deleteSpeechCacheAction({
        key,
        reason,
        idempotencyKey: idem(),
      })
    );
  });

  it("own account, then ownership (last: it changes who the Owner is)", async () => {
    current = owner;
    await expectAudited("offerOwnershipAction", () => A.admins.offerOwnershipAction(adminRoleHolder.id, reason));
    const offer = await db.ownershipTransfer.findFirstOrThrow({ where: { toId: adminRoleHolder.id } });
    await expectAudited("cancelOwnershipOfferAction", () => A.admins.cancelOwnershipOfferAction(offer.id));
    expect((await A.admins.offerOwnershipAction(adminRoleHolder.id, reason)).ok).toBe(true);
    const offer2 = await db.ownershipTransfer.findFirstOrThrow({ where: { toId: adminRoleHolder.id, id: { not: offer.id } } });
    current = await makeActor(adminRoleHolder.id);
    await expectAudited("answerOwnershipOfferAction", () => A.admins.answerOwnershipOfferAction(offer2.id, true));
    current = owner;
    await expectAudited("signOutEverywhereAction", () => A.account.signOutEverywhereAction(reason));
  });

  it("every console server action has a scenario above", () => {
    const missing = exportedActions.filter((n) => !WITHOUT_SERVICE.has(n) && !covered.has(n));
    expect(missing).toEqual([]);
  });
});
