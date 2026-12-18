import { randomUUID } from "node:crypto";
import { db } from "@/server/db/client";
import { resetDb } from "@/test-utils/db";
import { makeActor, makeAdmin, staff } from "@/test-utils/actors";
import { resetEnvForTests } from "@/server/env";
import { resetMemoryLimits } from "@/server/rate-limit";
import { fakeKlecx, DEMO_DELETED_USER_ID } from "@/server/klecx/fake";
import type { Actor } from "@/server/authz/permissions";
import type { ActionResult } from "@/server/authz/actions";

/**
 * Guide Step 7.1 — step-up on every action A3 lists: erase an account now,
 * change an email (and the rest of account recovery), reset two-factor (and
 * end a person's sessions: every `users.security` action), approve a
 * four-eyes request, pause `ai` or `signups` (and turn on image generation),
 * run a job that erases data, manage admins and roles, transfer ownership.
 * Each is called as the Owner **without** a fresh code: it must answer
 * `step_up_required`, send nothing to Klecx and change nothing.
 */

let current: Actor;
jest.mock("@/server/authz/permissions", () => {
  const actual = jest.requireActual("@/server/authz/permissions");
  return { ...actual, actorFor: jest.fn(async () => ({ ...current, requestId: randomUUID() })) };
});
jest.mock("next/cache", () => ({ revalidatePath: jest.fn(), revalidateTag: jest.fn() }));

/* eslint-disable @typescript-eslint/no-require-imports */
const admins = require("@/app/(console)/admins/actions");
const roles = require("@/app/(console)/roles/actions");
const approvals = require("@/app/(console)/approvals/actions");
const features = require("@/app/(console)/operations/features/actions");
const jobs = require("@/app/(console)/operations/jobs/actions");
const accountActions = require("@/app/(console)/people/[userId]/account-actions");
const recovery = require("@/app/(console)/people/[userId]/recovery-actions");
const deletions = require("@/app/(console)/people/deletions/actions");
/* eslint-enable @typescript-eslint/no-require-imports */

const USER = "usr_demo";
const reason = "Step 7.1 step-up check";
const idem = () => randomUUID();
const saved = { ...process.env };

let ownerNoStepUp: Actor;
let target: { id: string };
let approvalId: string;
let transferId: string;
let secondAdmin: { id: string };

beforeAll(async () => {
  await resetDb();
  resetMemoryLimits();
  process.env.KLECX_FAKE = "true";
  resetEnvForTests();
  fakeKlecx.reset();
  const owner = await makeAdmin({ roleKeys: ["owner"] });
  ownerNoStepUp = await makeActor(owner.id, { stepUp: false });
  target = await makeAdmin({ roleKeys: ["support"] });
  secondAdmin = await makeAdmin({ roleKeys: ["admin"] });
  // A pending IP reveal asked by someone else, for the Owner to decide.
  const asker = await staff(["admin"]);
  const { requestIpReveal } = await import("@/server/services/people");
  await requestIpReveal(asker.actor, USER, reason);
  approvalId = (await db.approvalRequest.findFirstOrThrow()).id;
  // A pending ownership offer to the second Admin (made with step-up).
  const ownerWithCode = await makeActor(owner.id);
  const { offerOwnership } = await import("@/server/services/ownership");
  await offerOwnership(ownerWithCode, { toId: secondAdmin.id, reason });
  transferId = (await db.ownershipTransfer.findFirstOrThrow()).id;
});

afterAll(async () => {
  process.env = saved;
  resetEnvForTests();
  await db.$disconnect();
});

const CASES: [string, () => Promise<ActionResult<unknown>>][] = [
  ["erase an account now", () => deletions.deletionAction({ kind: "erase", userId: DEMO_DELETED_USER_ID, reason, idempotencyKey: idem() })],
  [
    "change an email",
    () => recovery.changeEmailAction(USER, { newEmail: "x@example.com", identityCheck: "Matched the last invoice", reason, idempotencyKey: idem() }),
  ],
  ["send a set-password link", () => recovery.sendPasswordLinkAction(USER, { reason, idempotencyKey: idem() })],
  [
    "remove a sign-in method",
    () =>
      recovery.removeSignInMethodAction(USER, {
        provider: "google",
        identityCheck: "Matched the last invoice",
        sendPasswordLink: true,
        reason,
        idempotencyKey: idem(),
      }),
  ],
  [
    "reset two-factor",
    () => accountActions.accountAction({ kind: "reset_two_factor", identityCheck: "Matched the last invoice", userId: USER, reason, idempotencyKey: idem() }),
  ],
  ["end a person's sessions", () => accountActions.accountAction({ kind: "revoke_sessions", userId: USER, reason, idempotencyKey: idem() })],
  ["approve a four-eyes request", () => approvals.decideApprovalAction(approvalId, "approve", "ok")],
  ["pause ai", () => features.setFeatureSwitchAction({ key: "ai", enabled: false, reason, confirmPhrase: "pause ai", idempotencyKey: idem() })],
  [
    "pause signups",
    () => features.setFeatureSwitchAction({ key: "signups", enabled: false, reason, confirmPhrase: "pause signups", idempotencyKey: idem() }),
  ],
  [
    "turn on image generation",
    () => features.setFeatureSwitchAction({ key: "imageGeneration", enabled: true, reason, confirmPhrase: "turn on images", idempotencyKey: idem() }),
  ],
  ["run a job that erases data", () => jobs.runJobAction({ job: "purge-deleted", reason, confirm: "purge-deleted", idempotencyKey: idem() })],
  ["invite an admin", () => admins.inviteAdminAction({ email: "new@example.com", roleIds: ["support"], reason })],
  ["change an admin's roles", () => admins.setAdminRolesAction(target.id, ["billing"], reason)],
  ["disable an admin", () => admins.disableAdminAction(target.id, reason)],
  ["end an admin's sessions", () => admins.endAdminSessionsAction(target.id, reason)],
  ["reset an admin's two-factor", () => admins.resetAdminTwoFactorAction(target.id, reason)],
  ["send an admin a password link", () => admins.sendAdminPasswordLinkAction(target.id, reason)],
  [
    "create a role",
    () => roles.createRoleAction({ name: "No code", permissions: ["users.read"], creditAdjustLimit: null, creditAdjustDailyLimit: null, reason }),
  ],
  ["offer ownership", () => admins.offerOwnershipAction(target.id, reason)],
  ["accept ownership", () => admins.answerOwnershipOfferAction(transferId, true)],
];

describe("Step 7.1 — high-impact actions ask for a fresh code", () => {
  it.each(CASES)("%s", async (name, run) => {
    current = name === "accept ownership" ? await makeActor(secondAdmin.id, { stepUp: false }) : ownerNoStepUp;
    const sent = fakeKlecx.requests.length;
    const okRows = await db.adminAuditLog.count({ where: { result: "ok" } });
    const res = await run();
    expect(res).toMatchObject({ ok: false, error: "step_up_required" });
    // Refused before anything is sent or changed.
    expect(fakeKlecx.requests.slice(sent).filter((r) => r.method !== "GET")).toEqual([]);
    expect(await db.adminAuditLog.count({ where: { result: "ok" } })).toBe(okRows);
  });
});
