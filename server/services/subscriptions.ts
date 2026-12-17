import "server-only";
import { randomUUID } from "node:crypto";
import { db } from "@/server/db/client";
import { audit } from "@/server/audit";
import { authorize, Refused, type Actor } from "@/server/authz/permissions";
import { klecxFor } from "@/server/klecx/client";
import { KLECX_USER_ID } from "@/server/services/people";
import { REASON_MAX, REASON_MIN } from "@/lib/people/account-actions";
import {
  BILLING_INTERVALS,
  DISPUTE_RESOLUTIONS,
  PAID_PLANS,
  PLAN_CHANGE_MAX_ADJUST,
  PLAN_LABELS,
  PRORATIONS,
  SUBSCRIPTION_STATUS_LABELS,
  klecxCancelSubscriptionSchema,
  klecxChangePlanSchema,
  klecxClearDisputeSchema,
  klecxDisputeEvidenceSchema,
  klecxRefundApprovalResultSchema,
  klecxSubscriptionListSchema,
  klecxUserSubscriptionSchema,
  type BillingInterval,
  type DisputeResolution,
  type KlecxDisputeEvidence,
  type KlecxSubscriptionList,
  type KlecxUserSubscription,
  type PaidPlan,
  type Proration,
} from "@/lib/schemas/klecx/subscriptions";

/**
 * Subscriptions and their actions (guide Step 5.1, `ADMIN_CONSOLE.md` §1, §5,
 * §6, §12) and dispute evidence packs (Step 5.4, `ADMIN_CONSOLE.md` §2).
 *
 * - The person's **Billing** tab: `getUserSubscription()` (`billing.read`).
 * - Billing → **Disputes**: `listDisputes()` (`billing.read`).
 * - Dispute evidence pack: `getDisputeEvidence()` (`billing.read`; attaches
 *   an active approved IP reveal for the person when the admin holds one,
 *   and audits the download in both apps).
 * - Actions (`billing.manage`, a reason, an idempotency key; the Klecx client
 *   writes this app's audit row with Klecx's result): `cancelSubscription()`
 *   (at the period end, or now), `changePlan()` (up or down, with the
 *   proration and the credits chosen), `clearDispute()`,
 *   `recordRefundApproval()` (the refund itself is issued in Creem).
 *
 * Klecx applies every action as Creem's webhook would, and checks everything again.
 */

const SUBSCRIPTION_ID = /^[A-Za-z0-9_-]{1,64}$/;
const PAYMENT_ID = /^[A-Za-z0-9_.:-]{1,128}$/;
const NOTE_MIN = 3;
const NOTE_MAX = 1000;
/** Klecx's `adminRefundApprovalSchema` limit: $10,000. */
export const REFUND_MAX_CENTS = 1_000_000;

function cleanReason(reason: unknown): string {
  const r = typeof reason === "string" ? reason.trim() : "";
  if (r.length < REASON_MIN || r.length > REASON_MAX)
    throw new Refused("invalid", `Give a reason between ${REASON_MIN} and ${REASON_MAX} characters.`);
  return r;
}

function checkUserId(userId: string) {
  if (!KLECX_USER_ID.test(userId)) throw new Refused("not_found", "Unknown person.");
}

function checkSubscriptionId(id: string) {
  if (!SUBSCRIPTION_ID.test(id)) throw new Refused("not_found", "Unknown subscription.");
}

const subPath = (id: string, rest: string) => `/api/v1/admin/subscriptions/${encodeURIComponent(id)}/${rest}`;

function writeOptions(base: { idempotencyKey?: string; userId: string }, reason: string, action: string) {
  return {
    idempotencyKey: base.idempotencyKey?.trim() || randomUUID(),
    reason,
    audit: { action, targetType: "user", targetId: base.userId },
  };
}

// ── Read ───────────────────────────────────────────────────────────────────

/** The person's Billing tab (`billing.read`). */
export async function getUserSubscription(actor: Actor, userId: string): Promise<KlecxUserSubscription> {
  await authorize(actor, "billing.read", { action: "user.subscription_viewed", targetType: "user", targetId: userId });
  checkUserId(userId);
  const klecx = await klecxFor(actor);
  return klecx.get(`/api/v1/admin/users/${encodeURIComponent(userId)}/subscription`, klecxUserSubscriptionSchema);
}

/** Billing → Disputes (`billing.read`): every DISPUTED subscription, newest change first. */
export async function listDisputes(actor: Actor, cursor?: string): Promise<KlecxSubscriptionList> {
  await authorize(actor, "billing.read", { action: "subscription.disputes_listed" });
  const qs = new URLSearchParams({ status: "DISPUTED" });
  if (cursor && SUBSCRIPTION_ID.test(cursor)) qs.set("cursor", cursor);
  const klecx = await klecxFor(actor);
  return klecx.get(`/api/v1/admin/subscriptions?${qs}`, klecxSubscriptionListSchema);
}

/**
 * Step 5.4 — Dispute evidence pack (`ADMIN_CONSOLE.md` §2, `billing.read`).
 * If `userId` is provided and this admin currently holds an approved, unexpired
 * `ip_reveal` for that person (and `users.ip.request`), signs `ipSubject` +
 * `approvalId` into the token so Klecx includes sign-in IP addresses; otherwise
 * Klecx leaves every `ipAddress` null. Audited in both apps.
 */
export async function getDisputeEvidence(
  actor: Actor,
  subscriptionId: string,
  opts: { userId?: string; paymentId?: string } = {}
): Promise<KlecxDisputeEvidence> {
  await authorize(actor, "billing.read", {
    action: "subscription.dispute_evidence_downloaded",
    targetType: opts.userId && KLECX_USER_ID.test(opts.userId) ? "user" : "subscription",
    targetId: opts.userId && KLECX_USER_ID.test(opts.userId) ? opts.userId : subscriptionId,
  });
  checkSubscriptionId(subscriptionId);
  const paymentId = opts.paymentId?.trim();
  if (paymentId && !PAYMENT_ID.test(paymentId)) {
    throw new Refused("invalid", "Invalid payment id.");
  }
  const userId = opts.userId?.trim();
  let ipReveal: { subject: string; approvalId: string } | undefined;
  if (
    userId &&
    KLECX_USER_ID.test(userId) &&
    actor.access.permissions.has("users.ip.request")
  ) {
    const active = await db.approvalRequest.findFirst({
      where: {
        kind: "ip_reveal",
        requesterId: actor.id,
        targetUserId: userId,
        status: "APPROVED",
        validUntil: { gt: new Date() },
      },
      orderBy: { validUntil: "desc" },
      select: { id: true },
    });
    if (active) {
      ipReveal = { subject: userId, approvalId: active.id };
    }
  }

  const qs = paymentId ? `?${new URLSearchParams({ paymentId })}` : "";
  const klecx = await klecxFor(actor);
  const { data } = await klecx.request(
    "GET",
    `${subPath(subscriptionId, "dispute-evidence")}${qs}`,
    klecxDisputeEvidenceSchema,
    ipReveal ? { ipReveal } : undefined
  );

  await audit({
    adminId: actor.id,
    action: "subscription.dispute_evidence_downloaded",
    permission: "billing.read",
    targetType: "user",
    targetId: data.subscription.userId,
    metadata: {
      subscriptionId: data.subscription.id,
      paymentId: paymentId ?? null,
      transactionId: data.payment.transactionId,
      ipsIncluded: data.ipsIncluded,
      approvalId: data.ipRevealApprovalId,
      billingEvents: data.billingEvents.length,
      creditLedgerRows: data.creditLedger.length,
      signIns: data.signIns.length,
    },
    result: "ok",
    requestId: actor.requestId,
    ip: actor.ip,
  });

  return data;
}

// ── Actions ────────────────────────────────────────────────────────────────

type WriteBase = { userId: string; subscriptionId: string; reason: string; idempotencyKey?: string };

export type SubscriptionActionRequest =
  | (WriteBase & { kind: "cancel"; when: "period_end" | "now" })
  | (WriteBase & {
      kind: "change_plan";
      plan: PaidPlan;
      interval: BillingInterval;
      proration: Proration;
      creditsAction: "none" | "set_to_plan" | { adjust: number };
    })
  | (WriteBase & { kind: "clear_dispute"; status: DisputeResolution })
  | (WriteBase & { kind: "refund_approval"; amountCents: number; note: string });

const statusLabel = (s: string) => SUBSCRIPTION_STATUS_LABELS[s] ?? s;
const planLabel = (p: string) => PLAN_LABELS[p] ?? p;

/** One entry point for the Billing tab's and the Disputes page's buttons (one server action). */
export async function runSubscriptionAction(
  actor: Actor,
  req: SubscriptionActionRequest
): Promise<{ message: string }> {
  // Every action needs billing.manage; refusals are audited by `authorize()`.
  const auditAction =
    req.kind === "cancel"
      ? "subscription.cancelled"
      : req.kind === "change_plan"
        ? "subscription.plan_changed"
        : req.kind === "clear_dispute"
          ? "subscription.dispute_cleared"
          : req.kind === "refund_approval"
            ? "subscription.refund_approved"
            : "subscription.action";
  await authorize(actor, "billing.manage", { action: auditAction, targetType: "user", targetId: req.userId });
  checkUserId(req.userId);
  checkSubscriptionId(req.subscriptionId);
  const reason = cleanReason(req.reason);
  const klecx = await klecxFor(actor);

  switch (req.kind) {
    case "cancel": {
      if (req.when !== "period_end" && req.when !== "now") throw new Refused("invalid", "Choose when to cancel.");
      const r = await klecx.post(
        subPath(req.subscriptionId, "cancel"),
        { when: req.when },
        klecxCancelSubscriptionSchema,
        writeOptions(req, reason, auditAction)
      );
      if (req.when === "period_end") {
        return {
          message: r.changed
            ? "Cancellation scheduled: the plan stays until the end of the paid period. The person was told."
            : "A cancellation was already scheduled.",
        };
      }
      return {
        message:
          r.subscription.status === "DISPUTED"
            ? "Cancelled in Creem (no more renewals). It stays Disputed here until the dispute is cleared."
            : `Cancelled now: the plan went from ${planLabel(r.planBefore)} to ${planLabel(r.planAfter)}. The person was told.`,
      };
    }

    case "change_plan": {
      if (!(PAID_PLANS as readonly string[]).includes(req.plan)) throw new Refused("invalid", "Choose a plan.");
      if (!(BILLING_INTERVALS as readonly string[]).includes(req.interval)) throw new Refused("invalid", "Choose a billing period.");
      if (!(PRORATIONS as readonly string[]).includes(req.proration)) throw new Refused("invalid", "Choose how to bill the change.");
      const credits = req.creditsAction;
      if (typeof credits === "object") {
        const n = credits?.adjust;
        if (!Number.isInteger(n) || n === 0 || Math.abs(n) > PLAN_CHANGE_MAX_ADJUST)
          throw new Refused("invalid", `The credit change must be a whole number from 1 to ${PLAN_CHANGE_MAX_ADJUST} (or negative).`);
      } else if (credits !== "none" && credits !== "set_to_plan") {
        throw new Refused("invalid", "Choose what happens to the credits.");
      }
      const r = await klecx.post(
        subPath(req.subscriptionId, "change-plan"),
        {
          plan: req.plan,
          interval: req.interval,
          proration: req.proration,
          creditsAction: typeof credits === "object" ? { adjust: credits.adjust } : credits,
        },
        klecxChangePlanSchema,
        writeOptions(req, reason, auditAction)
      );
      const plan = `${planLabel(req.plan)} (${req.interval === "year" ? "yearly" : "monthly"})`;
      if (r.creditsError) {
        return {
          message: `Plan changed to ${plan}, but the credits were not changed (${r.creditsError}). Use a credit adjustment.`,
        };
      }
      const delta = r.creditsDelta ?? 0;
      const creditsText =
        delta === 0 ? "Credits unchanged." : `Credits ${delta > 0 ? "+" : "−"}${Math.abs(delta).toLocaleString("en-US")}.`;
      return { message: `Plan changed to ${plan}. ${creditsText} The person was told.` };
    }

    case "clear_dispute": {
      if (!(DISPUTE_RESOLUTIONS as readonly string[]).includes(req.status))
        throw new Refused("invalid", "Choose how the dispute ended.");
      const r = await klecx.post(
        subPath(req.subscriptionId, "clear-dispute"),
        { status: req.status },
        klecxClearDisputeSchema,
        writeOptions(req, reason, auditAction)
      );
      return {
        message: `Dispute cleared: the subscription is ${statusLabel(r.subscription.status)} and the person's credits can be used again (effective plan ${planLabel(r.planAfter)}).`,
      };
    }

    case "refund_approval": {
      const amount = Number(req.amountCents);
      if (!Number.isInteger(amount) || amount < 1 || amount > REFUND_MAX_CENTS)
        throw new Refused("invalid", "Enter the refund amount (up to $10,000).");
      const note = typeof req.note === "string" ? req.note.trim() : "";
      if (note.length < NOTE_MIN || note.length > NOTE_MAX)
        throw new Refused("invalid", `Add a note between ${NOTE_MIN} and ${NOTE_MAX} characters.`);
      await klecx.post(
        "/api/v1/admin/refund-approvals",
        { subscriptionId: req.subscriptionId, amountCents: amount, note },
        klecxRefundApprovalResultSchema,
        writeOptions(req, reason, auditAction)
      );
      return { message: "Refund approval recorded. Issue the refund in Creem's dashboard; its webhook does the rest." };
    }

    default:
      throw new Refused("invalid", "Unknown action.");
  }
}
