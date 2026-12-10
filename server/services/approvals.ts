import "server-only";
import { db } from "@/server/db/client";
import { audit } from "@/server/audit";
import { sendEmail } from "@/server/email/send";
import { getEnv } from "@/server/env";
import { log } from "@/server/log";
import {
  auditRefusal,
  authorize,
  getAdminAccess,
  Refused,
  type Actor,
  type AdminAccess,
} from "@/server/authz/permissions";
import { sanitizeAuditMetadata } from "@/server/audit";
import type { Permission } from "@/lib/permissions/catalog";
import type {
  ApprovalKind,
  ApprovalStatus,
  Prisma,
} from "@/server/db/generated/client";

/**
 * Four eyes (guide A3, Step 1.3). Some actions need a second staff member's
 * approval before they run:
 *
 * | kind                | asked with        | decided by                                   | after approval            |
 * |---------------------|-------------------|----------------------------------------------|---------------------------|
 * | `credit_adjustment` | `credits.adjust`  | `approvals.decide` + `credits.adjust`        | runs once within 24 h     |
 * | `ip_reveal`         | `users.ip.request`| the Owner or an Admin (`approvals.decide`)   | the requester sees IPs 1 h|
 *
 * Nobody decides their own request, the Owner included. Unanswered requests
 * expire after 24 hours. Deciding needs step-up. The screens that make
 * requests come with their steps (credit adjustments in 5.2, IP reveals in
 * 4.1); this is the shared machinery and the Approvals screen.
 */

export const APPROVAL_TTL_HOURS = 24;
/** An approved credit adjustment runs within this window. */
export const APPROVED_RUN_WINDOW_HOURS = 24;
/** An approved IP reveal lasts this long. */
export const IP_REVEAL_HOURS = 1;

const KIND_RULES: Record<
  ApprovalKind,
  { requestPermission: Permission; deciderPermissions: Permission[] }
> = {
  credit_adjustment: {
    requestPermission: "credits.adjust",
    deciderPermissions: ["approvals.decide", "credits.adjust"],
  },
  ip_reveal: {
    requestPermission: "users.ip.request",
    deciderPermissions: ["approvals.decide"],
  },
};

export const APPROVAL_KIND_LABELS: Record<ApprovalKind, string> = {
  credit_adjustment: "Credit adjustment",
  ip_reveal: "Reveal sign-in IP addresses",
};

/** Whether `access` may decide requests of this kind (ignoring "not their own"). */
export function canDecideKind(
  access: AdminAccess,
  kind: ApprovalKind
): boolean {
  if (
    !KIND_RULES[kind].deciderPermissions.every((p) => access.permissions.has(p))
  )
    return false;
  // IP reveals: the Owner or an Admin only (guide A3).
  if (kind === "ip_reveal") return access.isOwner || access.isAdminRole;
  return true;
}

function hoursFrom(d: Date, hours: number) {
  return new Date(d.getTime() + hours * 60 * 60 * 1000);
}

/** Marks unanswered requests past their deadline as EXPIRED (run before reads; idempotent). */
export async function expireApprovals(now = new Date()): Promise<number> {
  const { count } = await db.approvalRequest.updateMany({
    where: { status: "PENDING", expiresAt: { lte: now } },
    data: { status: "EXPIRED" },
  });
  return count;
}

/** Klecx user ids are opaque strings (cuid/uuid). */
const TARGET_ID = /^[A-Za-z0-9_-]{1,100}$/;

export async function requestApproval(
  actor: Actor,
  input: {
    kind: ApprovalKind;
    targetUserId: string;
    payload: Record<string, unknown>;
    reason: string;
  }
): Promise<{ id: string; expiresAt: Date }> {
  const rules = KIND_RULES[input.kind];
  const action = `approval.requested`;
  await authorize(actor, rules.requestPermission, {
    action,
    targetType: "user",
    targetId: input.targetUserId,
  });
  if (!TARGET_ID.test(input.targetUserId))
    throw new Refused("invalid", "Unknown person.");
  const reason = input.reason.trim().slice(0, 500);
  if (!reason) throw new Refused("invalid", "Give a reason.");
  // The payload is the exact change: ids and numbers only, like the audit log.
  const { clean, dropped } = sanitizeAuditMetadata(input.payload);
  if (dropped.length)
    throw new Refused("invalid", "The request can only hold ids and numbers.");

  const now = new Date();
  const expiresAt = hoursFrom(now, APPROVAL_TTL_HOURS);
  const created = await db.$transaction(async (tx) => {
    const row = await tx.approvalRequest.create({
      data: {
        kind: input.kind,
        requesterId: actor.id,
        targetUserId: input.targetUserId,
        payload: (clean ?? {}) as Prisma.InputJsonObject,
        reason,
        expiresAt,
      },
      select: { id: true },
    });
    await audit(
      {
        adminId: actor.id,
        action,
        permission: rules.requestPermission,
        targetType: "user",
        targetId: input.targetUserId,
        reason,
        metadata: { approvalId: row.id, kind: input.kind, ...(clean ?? {}) },
        result: "ok",
        requestId: actor.requestId,
        ip: actor.ip,
      },
      tx
    );
    return row;
  });
  await notifyDeciders(created.id, input.kind, actor.id);
  return { id: created.id, expiresAt };
}

/** Emails everyone who could decide (not the requester). Ids only: the details are in the backoffice. */
async function notifyDeciders(
  approvalId: string,
  kind: ApprovalKind,
  requesterId: string
) {
  const candidates = await db.admin.findMany({
    where: { status: "ACTIVE", id: { not: requesterId } },
    select: { id: true, email: true },
  });
  const env = getEnv();
  const link = new URL(`/approvals?id=${approvalId}`, env.APP_URL).toString();
  let sent = 0;
  for (const c of candidates) {
    if (!canDecideKind(await getAdminAccess(c.id), kind)) continue;
    await sendEmail({
      to: c.email,
      subject: `Approval needed: ${APPROVAL_KIND_LABELS[kind]}`,
      text: [
        `A staff member asked for a second person's approval in Klecx Backoffice (${env.APP_ENV}).`,
        "",
        `Request: ${APPROVAL_KIND_LABELS[kind]}`,
        `It expires in ${APPROVAL_TTL_HOURS} hours if nobody answers.`,
        "",
        link,
      ].join("\n"),
    });
    sent += 1;
  }
  log.info({ approvalId, kind, notified: sent }, "approval_requested");
}

export async function decideApproval(
  actor: Actor,
  input: { approvalId: string; decision: "approve" | "refuse"; note?: string }
): Promise<void> {
  const action =
    input.decision === "approve" ? "approval.approved" : "approval.refused";
  await authorize(actor, "approvals.decide", {
    action,
    stepUp: true,
    targetType: "approval",
    targetId: input.approvalId,
  });
  await expireApprovals();
  const req = await db.approvalRequest.findUnique({
    where: { id: input.approvalId },
  });
  if (!req) throw new Refused("not_found", "This request doesn't exist.");
  const target = { targetType: "approval", targetId: req.id };
  if (req.requesterId === actor.id) {
    await auditRefusal(
      actor,
      action,
      "approvals.decide",
      "not_on_self",
      target
    );
    throw new Refused("not_on_self", "Nobody decides their own request.");
  }
  if (!canDecideKind(actor.access, req.kind)) {
    await auditRefusal(actor, action, "approvals.decide", "forbidden", target);
    throw new Refused(
      "forbidden",
      req.kind === "ip_reveal"
        ? "Only the Owner or an Admin can approve an IP reveal."
        : "Approving this needs both approvals.decide and credits.adjust."
    );
  }
  const note = input.note?.trim().slice(0, 500) || null;
  if (input.decision === "refuse" && !note)
    throw new Refused("invalid", "Say why you refuse it.");

  const now = new Date();
  const validUntil =
    input.decision === "approve"
      ? hoursFrom(
          now,
          req.kind === "ip_reveal" ? IP_REVEAL_HOURS : APPROVED_RUN_WINDOW_HOURS
        )
      : null;
  await db.$transaction(async (tx) => {
    const updated = await tx.approvalRequest.updateMany({
      where: {
        id: req.id,
        status: "PENDING",
        expiresAt: { gt: now },
        requesterId: { not: actor.id },
      },
      data: {
        status: input.decision === "approve" ? "APPROVED" : "REFUSED",
        deciderId: actor.id,
        decisionNote: note,
        decidedAt: now,
        validUntil,
      },
    });
    if (updated.count !== 1)
      throw new Refused(
        "conflict",
        "This request was already decided or has expired."
      );
    await audit(
      {
        adminId: actor.id,
        action,
        permission: "approvals.decide",
        targetType: "approval",
        targetId: req.id,
        reason: note,
        metadata: {
          kind: req.kind,
          targetUserId: req.targetUserId,
          requesterId: req.requesterId,
        },
        result: "ok",
        requestId: actor.requestId,
        ip: actor.ip,
      },
      tx
    );
  });
}

/**
 * Uses an approved request, once (credit adjustments). Only the requester or
 * the approver may run it, within its window, with the approved kind and
 * target. Called inside the transaction that records the action, so a failed
 * action leaves the approval unused. Returns the approved payload.
 */
export async function consumeApproval(
  tx: Prisma.TransactionClient,
  actor: Actor,
  input: { approvalId: string; kind: ApprovalKind; targetUserId: string }
): Promise<Prisma.JsonObject> {
  const now = new Date();
  const req = await tx.approvalRequest.findUnique({
    where: { id: input.approvalId },
  });
  if (
    !req ||
    req.kind !== input.kind ||
    req.targetUserId !== input.targetUserId
  ) {
    throw new Refused("not_found", "No matching approval.");
  }
  if (req.kind === "ip_reveal")
    throw new Refused(
      "invalid",
      "IP reveals aren't run, they apply for an hour."
    );
  if (actor.id !== req.requesterId && actor.id !== req.deciderId) {
    throw new Refused(
      "forbidden",
      "Only the person who asked or the approver can run it."
    );
  }
  const used = await tx.approvalRequest.updateMany({
    where: { id: req.id, status: "APPROVED", validUntil: { gt: now } },
    data: { status: "EXECUTED", executedAt: now, executedById: actor.id },
  });
  if (used.count !== 1)
    throw new Refused(
      "conflict",
      "This approval was already used or has expired."
    );
  return req.payload as Prisma.JsonObject;
}

/** An approved, unexpired IP reveal of `targetUserId` for `adminId` (the requester), if any. */
export async function activeIpReveal(
  adminId: string,
  targetUserId: string,
  now = new Date()
) {
  return db.approvalRequest.findFirst({
    where: {
      kind: "ip_reveal",
      requesterId: adminId,
      targetUserId,
      status: "APPROVED",
      validUntil: { gt: now },
    },
    select: { id: true, validUntil: true },
  });
}

// ── Lists for the Approvals screen ──────────────────────────────────────────

export type ApprovalListItem = {
  id: string;
  kind: ApprovalKind;
  status: ApprovalStatus;
  targetUserId: string;
  payload: Prisma.JsonValue;
  reason: string;
  requester: { id: string; name: string };
  decider: { id: string; name: string } | null;
  decisionNote: string | null;
  createdAt: Date;
  decidedAt: Date | null;
  expiresAt: Date;
  validUntil: Date | null;
  executedAt: Date | null;
  canDecide: boolean;
};

export async function listApprovals(
  access: AdminAccess,
  view: "pending" | "mine" | "history"
): Promise<ApprovalListItem[]> {
  await expireApprovals();
  const where: Prisma.ApprovalRequestWhereInput =
    view === "pending"
      ? { status: "PENDING", requesterId: { not: access.adminId } }
      : view === "mine"
        ? { requesterId: access.adminId }
        : access.permissions.has("approvals.decide")
          ? { status: { not: "PENDING" } }
          : // Without approvals.decide, the history shows only one's own requests.
            { status: { not: "PENDING" }, requesterId: access.adminId };
  const rows = await db.approvalRequest.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: 200,
    include: {
      requester: { select: { id: true, name: true, email: true } },
      decider: { select: { id: true, name: true, email: true } },
    },
  });
  return rows
    .map((r) => ({
      id: r.id,
      kind: r.kind,
      status: r.status,
      targetUserId: r.targetUserId,
      payload: r.payload,
      reason: r.reason,
      requester: {
        id: r.requester.id,
        name: r.requester.name || r.requester.email,
      },
      decider: r.decider
        ? { id: r.decider.id, name: r.decider.name || r.decider.email }
        : null,
      decisionNote: r.decisionNote,
      createdAt: r.createdAt,
      decidedAt: r.decidedAt,
      expiresAt: r.expiresAt,
      validUntil: r.validUntil,
      executedAt: r.executedAt,
      canDecide:
        r.status === "PENDING" &&
        r.requesterId !== access.adminId &&
        canDecideKind(access, r.kind),
    }))
    .filter((r) => view !== "pending" || r.canDecide);
}
