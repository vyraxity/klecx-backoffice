import "server-only";
import { randomUUID } from "node:crypto";
import { authorize, Refused, type Actor } from "@/server/authz/permissions";
import { klecxFor } from "@/server/klecx/client";
import { KLECX_USER_ID } from "@/server/services/people";
import { REASON_MAX, REASON_MIN } from "@/lib/people/account-actions";
import {
  BILLING_EVENT_STATUSES,
  klecxBillingEventDetailSchema,
  klecxBillingEventListSchema,
  klecxRerunBillingEventSchema,
  klecxUserCheckoutsSchema,
  type BillingEventStatus,
  type KlecxBillingEventDetail,
  type KlecxBillingEventList,
  type KlecxUserCheckouts,
} from "@/lib/schemas/klecx/billing-events";

/**
 * Billing events inbox, re-run and checkout troubleshooting (guide Step 5.3,
 * Klecx `ADMIN_CONSOLE.md` §4, §13).
 *
 * - Billing → **Events inbox** `listBillingEvents()` and the event page
 *   `getBillingEvent()` (`billing.read`; the payload comes masked from Klecx
 *   without `users.pii`).
 * - The person's Billing tab: `getUserCheckouts()` and their events
 *   (`listBillingEvents({ userId })`) (`billing.read`).
 * - **Re-run** `rerunBillingEvent()` (`billing.manage`, a reason, an
 *   idempotency key): Klecx processes the stored event again through its
 *   state machine (a payment never grants twice); an event that matched
 *   nobody may be re-run for a person named here. Audited here by the Klecx
 *   client (`billing_event.rerun`) and in Klecx (`ADMIN_RERUN_BILLING_EVENT`).
 */

const EVENT_ID = /^[A-Za-z0-9_-]{1,128}$/;
const FILTER = /^[A-Za-z0-9_.:-]{1,100}$/;
export const RERUN_ACTION = "billing_event.rerun";

export type BillingEventFilters = {
  /** Default view: only events needing a person. */
  attention?: boolean;
  status?: string;
  type?: string;
  reason?: string;
  userId?: string;
  cursor?: string;
  limit?: number;
};

function checkEventId(id: string) {
  if (!EVENT_ID.test(id)) throw new Refused("not_found", "Unknown billing event.");
}

function checkUserId(userId: string) {
  if (!KLECX_USER_ID.test(userId)) throw new Refused("not_found", "Unknown person.");
}

/** The query string Klecx gets: unknown or malformed filters are dropped, not sent. */
export function billingEventsQuery(f: BillingEventFilters): URLSearchParams {
  const qs = new URLSearchParams();
  if (f.attention) qs.set("attention", "1");
  if (f.status && (BILLING_EVENT_STATUSES as readonly string[]).includes(f.status)) qs.set("status", f.status);
  if (f.type && FILTER.test(f.type)) qs.set("type", f.type);
  if (f.reason && FILTER.test(f.reason)) qs.set("reason", f.reason);
  if (f.userId && KLECX_USER_ID.test(f.userId)) qs.set("userId", f.userId);
  if (f.cursor && EVENT_ID.test(f.cursor)) qs.set("cursor", f.cursor);
  if (f.limit && Number.isInteger(f.limit) && f.limit >= 1 && f.limit <= 100) qs.set("limit", String(f.limit));
  return qs;
}

/** Billing → Events inbox, and a person's events (`billing.read`). */
export async function listBillingEvents(actor: Actor, filters: BillingEventFilters = {}): Promise<KlecxBillingEventList> {
  await authorize(actor, "billing.read", {
    action: "billing_event.listed",
    ...(filters.userId ? { targetType: "user", targetId: filters.userId } : {}),
  });
  const qs = billingEventsQuery(filters);
  const klecx = await klecxFor(actor);
  return klecx.get(`/api/v1/admin/billing-events${qs.size ? `?${qs}` : ""}`, klecxBillingEventListSchema);
}

/** The event page (`billing.read`). */
export async function getBillingEvent(actor: Actor, eventId: string): Promise<KlecxBillingEventDetail> {
  await authorize(actor, "billing.read", { action: "billing_event.viewed", targetType: "billing_event", targetId: eventId });
  checkEventId(eventId);
  const klecx = await klecxFor(actor);
  return klecx.get(`/api/v1/admin/billing-events/${encodeURIComponent(eventId)}`, klecxBillingEventDetailSchema);
}

/** The person's checkouts with their events (`billing.read`). */
export async function getUserCheckouts(actor: Actor, userId: string): Promise<KlecxUserCheckouts> {
  await authorize(actor, "billing.read", { action: "user.checkouts_viewed", targetType: "user", targetId: userId });
  checkUserId(userId);
  const klecx = await klecxFor(actor);
  return klecx.get(`/api/v1/admin/users/${encodeURIComponent(userId)}/checkouts`, klecxUserCheckoutsSchema);
}

export type RerunRequest = {
  eventId: string;
  /** The person the event already belongs to (for this app's audit row), if any. */
  eventUserId?: string | null;
  /** Re-run for this person: only for an event that matched nobody. */
  forUserId?: string;
  reason: string;
  idempotencyKey?: string;
};

const STATUS_WORDS: Record<BillingEventStatus, string> = {
  RECEIVED: "received",
  PROCESSED: "applied",
  IGNORED: "ignored",
  FAILED: "failed",
};

/** Re-run a stored event (`billing.manage`). Answers in words what Klecx did. */
export async function rerunBillingEvent(actor: Actor, req: RerunRequest): Promise<{ message: string; status: BillingEventStatus }> {
  const forUserId = req.forUserId?.trim() || undefined;
  const auditTarget = forUserId ?? req.eventUserId ?? null;
  await authorize(actor, "billing.manage", {
    action: RERUN_ACTION,
    ...(auditTarget ? { targetType: "user", targetId: auditTarget } : { targetType: "billing_event", targetId: req.eventId }),
  });
  checkEventId(req.eventId);
  if (forUserId) checkUserId(forUserId);
  if (req.eventUserId) checkUserId(req.eventUserId);
  const reason = typeof req.reason === "string" ? req.reason.trim() : "";
  if (reason.length < REASON_MIN || reason.length > REASON_MAX)
    throw new Refused("invalid", `Give a reason between ${REASON_MIN} and ${REASON_MAX} characters.`);

  const klecx = await klecxFor(actor);
  const r = await klecx.post(
    `/api/v1/admin/billing-events/${encodeURIComponent(req.eventId)}/rerun`,
    forUserId ? { userId: forUserId } : {},
    klecxRerunBillingEventSchema,
    {
      idempotencyKey: req.idempotencyKey?.trim() || randomUUID(),
      reason,
      audit: {
        action: RERUN_ACTION,
        ...(auditTarget
          ? { targetType: "user", targetId: auditTarget }
          : { targetType: "billing_event", targetId: req.eventId }),
        metadata: { eventId: req.eventId, ...(forUserId ? { forUserId } : {}) },
      },
    }
  );

  if (r.repeated) return { message: `Already re-run: the event is ${STATUS_WORDS[r.status]}.`, status: r.status };
  if (r.status === "PROCESSED") {
    return {
      message: forUserId
        ? `Applied to ${forUserId}. Check their plan and credits.`
        : "Applied. Check the person's plan and credits.",
      status: r.status,
    };
  }
  if (r.status === "FAILED") {
    return { message: "The re-run failed again. The error is on the event; try later or ask a developer.", status: r.status };
  }
  return {
    message: r.changed
      ? `Re-run: now ${STATUS_WORDS[r.status]}${r.outcomeReason ? ` (${r.outcomeReason})` : ""}.`
      : `Re-run: nothing changed, still ${STATUS_WORDS[r.status]}${r.outcomeReason ? ` (${r.outcomeReason})` : ""}.`,
    status: r.status,
  };
}
