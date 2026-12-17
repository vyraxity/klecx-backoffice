import { z } from "zod";

/**
 * Step 5.5 — subscriptions out of step with Creem. Mirrors Klecx's allow-list
 * DTOs in `lib/schemas/admin/responses.ts` (`adminBillingDriftListDto`,
 * `adminResyncBillingDriftDto`, `adminDismissBillingDriftDto`).
 */

const iso = z.string();
const planKey = z.string();
const interval = z.enum(["month", "year"]);

export const DRIFT_STATES = ["open", "resolved"] as const;
export type DriftState = (typeof DRIFT_STATES)[number];

/** What each reason means, in the page's words. Unknown reasons show as-is. */
export const DRIFT_REASON_LABELS: Record<string, { label: string; help: string }> = {
  status: { label: "Status", help: "Creem's status maps to another status than ours." },
  scheduled_cancel: { label: "Cancellation scheduled in Creem", help: "Creem will stop renewing it; our row doesn't know." },
  cancel_flag: { label: "Cancellation undone in Creem", help: "Our row still says it ends at the period end; Creem renews it." },
  period_end: { label: "Period end", help: "The period ends more than 36 hours apart: often a missed renewal payment." },
  plan: { label: "Plan", help: "Creem's product sells another plan or billing period." },
  missing_at_provider: { label: "Not found in Creem", help: "Creem has no such subscription. Re-sync can't help: check Creem, then dismiss or cancel it." },
};

/** Creem's status words (Klecx's `ProviderSubscriptionStatus`). */
export const PROVIDER_STATUS_LABELS: Record<string, string> = {
  active: "Active",
  trialing: "Trial",
  past_due: "Past due",
  unpaid: "Unpaid",
  paused: "Paused",
  scheduled_cancel: "Active, cancellation scheduled",
  canceled: "Cancelled",
  expired: "Expired",
  unknown: "Unknown",
};

export const DRIFT_RESOLUTION_LABELS: Record<string, string> = {
  cleared: "Back in step by itself",
  resynced: "Re-synced from Creem",
  dismissed: "Dismissed",
};

const current = z.object({
  status: z.string(),
  plan: planKey,
  interval,
  cancelAtPeriodEnd: z.boolean(),
  currentPeriodEnd: iso.nullable(),
  lastEventAt: iso.nullable(),
});

export const klecxBillingDriftSchema = z.object({
  id: z.string(),
  subscriptionId: z.string(),
  userId: z.string(),
  providerSubscriptionId: z.string(),
  reasons: z.array(z.string()),
  local: z.object({
    status: z.string(),
    plan: planKey,
    interval,
    cancelAtPeriodEnd: z.boolean(),
    currentPeriodEnd: iso.nullable(),
  }),
  provider: z.object({
    status: z.string().nullable(),
    plan: planKey.nullable(),
    interval: interval.nullable(),
    currentPeriodEnd: iso.nullable(),
  }),
  current: current.nullable(),
  detectedAt: iso,
  lastSeenAt: iso,
  resolvedAt: iso.nullable(),
  resolution: z.enum(["cleared", "resynced", "dismissed"]).nullable(),
  resolvedByAdminId: z.string().nullable(),
  resolveReason: z.string().nullable(),
  actions: z.object({ resync: z.boolean(), dismiss: z.boolean() }),
});
export type KlecxBillingDrift = z.infer<typeof klecxBillingDriftSchema>;

export const klecxBillingDriftListSchema = z.object({
  items: z.array(klecxBillingDriftSchema),
  nextCursor: z.string().nullable(),
  counts: z.object({ open: z.number(), resolved: z.number() }),
});
export type KlecxBillingDriftList = z.infer<typeof klecxBillingDriftListSchema>;

export const klecxResyncBillingDriftSchema = z.object({
  driftId: z.string(),
  resolved: z.boolean(),
  remainingReasons: z.array(z.string()),
  event: z.string(),
  applied: z.boolean(),
  before: current,
  after: current.nullable(),
});
export type KlecxResyncBillingDrift = z.infer<typeof klecxResyncBillingDriftSchema>;

export const klecxDismissBillingDriftSchema = z.object({
  driftId: z.string(),
  resolution: z.literal("dismissed"),
});
