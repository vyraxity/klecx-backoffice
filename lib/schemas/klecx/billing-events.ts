import { z } from "zod";

/**
 * Step 5.3 — billing events inbox, re-run and checkouts. Mirrors Klecx's
 * allow-list DTOs in `lib/schemas/admin/billing-events.ts` there
 * (`adminBillingEventListDto`, `adminBillingEventDetailDto`,
 * `adminRerunBillingEventDto`, `adminUserCheckoutsDto`). A payload comes with
 * the buyer's email masked and their name and address hidden unless the admin
 * holds `users.pii`.
 */

export const BILLING_EVENT_STATUSES = ["RECEIVED", "PROCESSED", "IGNORED", "FAILED"] as const;
export type BillingEventStatus = (typeof BILLING_EVENT_STATUSES)[number];

export const BILLING_EVENT_STATUS_LABELS: Record<BillingEventStatus, string> = {
  RECEIVED: "Received",
  PROCESSED: "Applied",
  IGNORED: "Ignored",
  FAILED: "Failed",
};

/**
 * Klecx's ignore reasons (`server/billing/handlers.ts` there), in words. The
 * ones needing a person come from Klecx (`attentionReasons`); this list only
 * explains them.
 */
export const BILLING_EVENT_REASON_LABELS: Record<string, { label: string; help: string }> = {
  user_not_found: {
    label: "Matched nobody",
    help: "No checkout, metadata or stored Creem id points to a Klecx account (e.g. a payment link without our checkout id). Restore the checkout or re-run it for the person.",
  },
  unknown_product: {
    label: "Unknown product",
    help: "The Creem product isn't one of Klecx's plans and nothing else told the plan. Check the product ids in Klecx's settings.",
  },
  other_subscription: {
    label: "Another subscription",
    help: "The event is about a Creem subscription other than the person's current one. A payment for it was not granted.",
  },
  refund_without_grant: {
    label: "Refund without a grant",
    help: "A refund of a payment Klecx never granted credits for. Nothing was taken back.",
  },
  refunded_before_paid: {
    label: "Refunded before paid",
    help: "The whole payment was refunded before its payment event arrived: the plan was ended.",
  },
  malformed_refund: { label: "Unreadable refund", help: "The refund event didn't carry what Klecx needs." },
  stale_event: { label: "Older than the last event", help: "Arrived after a newer event: it didn't change the subscription." },
  no_change: { label: "No change", help: "Nothing to change." },
  mid_period_payment: { label: "Mid-period payment", help: "The prorated charge of an upgrade: the upgrade already added the credits." },
  unhandled_event_type: { label: "Not used by Klecx", help: "Klecx doesn't act on this event type." },
  no_subscription: { label: "No subscription", help: "A checkout without a subscription." },
};

export const CHECKOUT_STATE_LABELS: Record<CheckoutState, { label: string; tone: "success" | "danger" | "neutral" | "warning" }> = {
  active: { label: "Applied", tone: "success" },
  needs_attention: { label: "Needs attention", tone: "danger" },
  received: { label: "Events received", tone: "neutral" },
  pending: { label: "Waiting for payment", tone: "neutral" },
  no_payment: { label: "No payment received", tone: "warning" },
};

const iso = z.string();
const eventStatus = z.enum(BILLING_EVENT_STATUSES);
const plan = z.string();
const interval = z.enum(["month", "year"]);
const checkoutState = z.enum(["active", "needs_attention", "received", "pending", "no_payment"]);
export type CheckoutState = z.infer<typeof checkoutState>;

export const klecxBillingEventSchema = z.object({
  id: z.string(),
  provider: z.string(),
  providerEventId: z.string(),
  type: z.string(),
  status: eventStatus,
  reason: z.string().nullable(),
  error: z.string().nullable(),
  userId: z.string().nullable(),
  receivedAt: iso,
  processedAt: iso.nullable(),
  requestId: z.string().nullable(),
  providerCustomerId: z.string().nullable(),
  providerSubscriptionId: z.string().nullable(),
  transactionId: z.string().nullable(),
  needsAttention: z.boolean(),
  actions: z.object({ rerun: z.boolean(), rerunForPerson: z.boolean() }),
});
export type KlecxBillingEvent = z.infer<typeof klecxBillingEventSchema>;

export const klecxBillingEventListSchema = z.object({
  items: z.array(klecxBillingEventSchema),
  nextCursor: z.string().nullable(),
  attentionCount: z.number().int(),
  attentionReasons: z.array(z.string()),
  types: z.array(z.string()),
});
export type KlecxBillingEventList = z.infer<typeof klecxBillingEventListSchema>;

export const klecxBillingEventDetailSchema = klecxBillingEventSchema.extend({
  payload: z.unknown(),
  payloadMasked: z.boolean(),
  checkout: z.object({ id: z.string(), userId: z.string(), plan, interval, createdAt: iso }).nullable(),
  suggestedUsers: z.array(z.object({ userId: z.string(), email: z.string(), emailMasked: z.boolean() })),
  reruns: z.array(
    z.object({
      id: z.string(),
      adminId: z.string().nullable(),
      adminEmail: z.string().nullable(),
      previousStatus: z.string().nullable(),
      status: z.string().nullable(),
      outcomeReason: z.string().nullable(),
      forUserId: z.string().nullable(),
      createdAt: iso,
    })
  ),
});
export type KlecxBillingEventDetail = z.infer<typeof klecxBillingEventDetailSchema>;

export const klecxRerunBillingEventSchema = z.object({
  event: klecxBillingEventSchema,
  previousStatus: eventStatus,
  previousReason: z.string().nullable(),
  status: eventStatus,
  outcomeReason: z.string().nullable(),
  changed: z.boolean(),
  repeated: z.boolean(),
});
export type KlecxRerunBillingEvent = z.infer<typeof klecxRerunBillingEventSchema>;

export const klecxUserCheckoutsSchema = z.object({
  userId: z.string(),
  checkouts: z.array(
    z.object({
      id: z.string(),
      plan,
      interval,
      providerCheckoutId: z.string().nullable(),
      createdAt: iso,
      consent: z.object({ version: z.string(), createdAt: iso }).nullable(),
      state: checkoutState,
      events: z.array(klecxBillingEventSchema),
    })
  ),
  unmatchedEvents: z.array(klecxBillingEventSchema),
});
export type KlecxUserCheckouts = z.infer<typeof klecxUserCheckoutsSchema>;
