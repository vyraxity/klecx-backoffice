import { z } from "zod";

/**
 * Step 5.1 — subscriptions and their actions. Mirrors Klecx's allow-list DTOs
 * in `lib/schemas/admin/responses.ts` (`adminUserSubscriptionDto`,
 * `adminSubscriptionListDto`, `adminCancelSubscriptionDto`,
 * `adminChangePlanDto`, `adminClearDisputeDto`, `adminRefundApprovalDto`).
 */

export const SUBSCRIPTION_STATUSES = [
  "ACTIVE",
  "TRIALING",
  "PAST_DUE",
  "PAUSED",
  "CANCELED",
  "EXPIRED",
  "DISPUTED",
] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

export const SUBSCRIPTION_STATUS_LABELS: Record<string, string> = {
  ACTIVE: "Active",
  TRIALING: "Trial",
  PAST_DUE: "Past due",
  PAUSED: "Paused",
  CANCELED: "Cancelled",
  EXPIRED: "Expired",
  DISPUTED: "Disputed",
};

export const PAID_PLANS = ["LITE", "STANDARD", "PRO"] as const;
export type PaidPlan = (typeof PAID_PLANS)[number];
export const PLAN_LABELS: Record<string, string> = {
  FREE: "Free",
  LITE: "Lite",
  STANDARD: "Standard",
  PRO: "Pro",
};

export const BILLING_INTERVALS = ["month", "year"] as const;
export type BillingInterval = (typeof BILLING_INTERVALS)[number];

/** Klecx's `PlanChangeProration` → Creem's `update_behavior`. */
export const PRORATIONS = ["charge_immediately", "charge_next_invoice", "none"] as const;
export type Proration = (typeof PRORATIONS)[number];
export const PRORATION_LABELS: Record<Proration, { label: string; effect: string }> = {
  charge_immediately: {
    label: "Charge the difference now",
    effect: "Creem charges the prorated difference at once (an upgrade the person would make themselves).",
  },
  charge_next_invoice: {
    label: "Add the difference to the next invoice",
    effect: "Unused time counts toward the new price; the difference is billed with the next renewal. The billing date stays.",
  },
  none: {
    label: "No proration",
    effect: "Nothing is charged or credited now; the new price applies from the next period.",
  },
};

/** Klecx's `DISPUTE_RESOLUTIONS`. */
export const DISPUTE_RESOLUTIONS = ["ACTIVE", "CANCELED", "EXPIRED"] as const;
export type DisputeResolution = (typeof DISPUTE_RESOLUTIONS)[number];

/** Klecx's `PLAN_CHANGE_MAX_ADJUST`: a larger change is a credit adjustment (four eyes, Step 5.2). */
export const PLAN_CHANGE_MAX_ADJUST = 5_000;

export const klecxSubscriptionSchema = z.object({
  id: z.string(),
  userId: z.string(),
  plan: z.string(),
  interval: z.enum(BILLING_INTERVALS),
  status: z.string(),
  currentPeriodStart: z.string().nullable(),
  currentPeriodEnd: z.string().nullable(),
  cancelAtPeriodEnd: z.boolean(),
  providerCustomerId: z.string().nullable(),
  providerSubscriptionId: z.string().nullable(),
  lastEventAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  actions: z.object({
    cancelAtPeriodEnd: z.boolean(),
    cancelNow: z.boolean(),
    changePlan: z.boolean(),
    clearDispute: z.boolean(),
  }),
});
export type KlecxSubscription = z.infer<typeof klecxSubscriptionSchema>;

export const klecxRefundEligibilitySchema = z.object({
  eligible: z.boolean(),
  rule: z.enum(["first_purchase_14d", "renewal_7d", "error"]).nullable(),
  creditsUsedPct: z.number().nullable(),
  daysSincePayment: z.number().nullable(),
  paymentNumber: z.number(),
  previousRefunds: z.number(),
  paidAt: z.string().nullable(),
});
export type KlecxRefundEligibility = z.infer<typeof klecxRefundEligibilitySchema>;

export const klecxRefundApprovalSchema = z.object({
  id: z.string(),
  subscriptionId: z.string().nullable(),
  amountCents: z.number().nullable(),
  note: z.string().nullable(),
  eligibleAtApproval: z.boolean().nullable(),
  ruleAtApproval: z.string().nullable(),
  adminId: z.string().nullable(),
  adminEmail: z.string().nullable(),
  createdAt: z.string(),
});
export type KlecxRefundApproval = z.infer<typeof klecxRefundApprovalSchema>;

export const klecxPlanCatalogEntrySchema = z.object({
  key: z.string(),
  credits: z.number(),
  members: z.number(),
});
export type KlecxPlanCatalogEntry = z.infer<typeof klecxPlanCatalogEntrySchema>;

/** `GET /api/v1/admin/users/:id/subscription`. */
export const klecxUserSubscriptionSchema = z.object({
  userId: z.string(),
  effectivePlan: z.string(),
  generationBlocked: z.boolean(),
  subscription: klecxSubscriptionSchema.nullable(),
  credits: z
    .object({
      planBalance: z.number(),
      topupBalance: z.number(),
      allowancePlan: z.string(),
      frozen: z.boolean(),
    })
    .nullable(),
  refund: klecxRefundEligibilitySchema.nullable(),
  refundPolicy: z.object({
    firstPurchaseDays: z.number(),
    firstPurchaseMaxUsedPct: z.number(),
    renewalDays: z.number(),
  }),
  refundApprovals: z.array(klecxRefundApprovalSchema),
  plans: z.array(klecxPlanCatalogEntrySchema),
});
export type KlecxUserSubscription = z.infer<typeof klecxUserSubscriptionSchema>;

/** `GET /api/v1/admin/subscriptions?status&cursor&limit`. */
export const klecxSubscriptionListSchema = z.object({
  items: z.array(
    klecxSubscriptionSchema.extend({
      effectivePlan: z.string(),
      disputedAt: z.string().nullable(),
    })
  ),
  nextCursor: z.string().nullable(),
  total: z.number(),
});
export type KlecxSubscriptionList = z.infer<typeof klecxSubscriptionListSchema>;

export const klecxCancelSubscriptionSchema = z.object({
  subscription: klecxSubscriptionSchema,
  changed: z.boolean(),
  planBefore: z.string(),
  planAfter: z.string(),
});

export const klecxChangePlanSchema = z.object({
  subscription: klecxSubscriptionSchema,
  kind: z.enum(["upgrade", "downgrade"]),
  planBefore: z.string(),
  planAfter: z.string(),
  creditsDelta: z.number().nullable(),
  creditsError: z.string().nullable(),
  balance: z.object({ planBalance: z.number(), topupBalance: z.number() }).nullable(),
});
export type KlecxChangePlanResult = z.infer<typeof klecxChangePlanSchema>;

export const klecxClearDisputeSchema = z.object({
  subscription: klecxSubscriptionSchema,
  planBefore: z.string(),
  planAfter: z.string(),
});

export const klecxRefundApprovalResultSchema = z.object({
  id: z.string(),
  createdAt: z.string(),
  refund: klecxRefundEligibilitySchema,
});

// ── Step 5.4: dispute evidence pack ────────────────────────────────────────

export const klecxDisputeEvidenceEventSchema = z.object({
  id: z.string(),
  provider: z.string(),
  providerEventId: z.string(),
  type: z.string(),
  status: z.string(),
  error: z.string().nullable(),
  receivedAt: z.string(),
  processedAt: z.string().nullable(),
  transactionId: z.string().nullable(),
  subscriptionId: z.string().nullable(),
  customerId: z.string().nullable(),
  refundId: z.string().nullable(),
  disputeId: z.string().nullable(),
  grossPaymentCents: z.number().int(),
  taxCents: z.number().int(),
  refundExTaxCents: z.number().int(),
  disputeExTaxCents: z.number().int(),
});

export const klecxDisputeEvidenceConsentSchema = z.object({
  id: z.string(),
  kind: z.string(),
  plan: z.string(),
  interval: z.enum(BILLING_INTERVALS),
  version: z.string(),
  checkoutId: z.string().nullable(),
  createdAt: z.string(),
});

export const klecxDisputeEvidenceLedgerSchema = z.object({
  id: z.string(),
  type: z.string(),
  planDelta: z.number().int(),
  topupDelta: z.number().int(),
  planAfter: z.number().int(),
  topupAfter: z.number().int(),
  generationId: z.string().nullable(),
  reason: z.string().nullable(),
  estimated: z.boolean(),
  createdAt: z.string(),
});

export const klecxDisputeEvidenceSignInSchema = z.object({
  createdAt: z.string(),
  lastActiveAt: z.string(),
  expiresAt: z.string(),
  active: z.boolean(),
  deviceLabel: z.string().nullable(),
  country: z.string().nullable(),
  client: z.string().nullable(),
  ipAddress: z.string().nullable(),
});

/** `GET /api/v1/admin/subscriptions/:id/dispute-evidence?paymentId=` (`billing.read`). */
export const klecxDisputeEvidenceSchema = z.object({
  generatedAt: z.string(),
  subscription: z.object({
    id: z.string(),
    userId: z.string(),
    plan: z.string(),
    interval: z.enum(BILLING_INTERVALS),
    status: z.string(),
    currentPeriodStart: z.string().nullable(),
    currentPeriodEnd: z.string().nullable(),
    cancelAtPeriodEnd: z.boolean(),
    providerCustomerId: z.string().nullable(),
    providerSubscriptionId: z.string().nullable(),
    createdAt: z.string(),
    updatedAt: z.string(),
  }),
  account: z.object({
    userId: z.string(),
    email: z.string(),
    emailMasked: z.boolean(),
    emailVerified: z.boolean(),
    createdAt: z.string(),
    deletedAt: z.string().nullable(),
    suspendedAt: z.string().nullable(),
  }),
  terms: z.object({
    version: z.string(),
    consentVersionCurrent: z.string(),
    refundPolicyPath: z.string(),
  }),
  payment: z.object({
    paymentId: z.string().nullable(),
    transactionId: z.string().nullable(),
    paidAt: z.string().nullable(),
    creditsGranted: z.number().int().nullable(),
    periodStart: z.string(),
    periodEnd: z.string(),
  }),
  refundEligibility: klecxRefundEligibilitySchema,
  billingEvents: z.array(klecxDisputeEvidenceEventSchema),
  consents: z.array(klecxDisputeEvidenceConsentSchema),
  creditLedger: z.array(klecxDisputeEvidenceLedgerSchema),
  creditLedgerTruncated: z.boolean(),
  usage: z.object({
    totalCalls: z.number().int(),
    totalCreditsCharged: z.number().int(),
    byKind: z.array(
      z.object({
        kind: z.string(),
        calls: z.number().int(),
        creditsCharged: z.number().int(),
      })
    ),
    byDay: z.array(
      z.object({
        day: z.string(),
        calls: z.number().int(),
        creditsCharged: z.number().int(),
      })
    ),
    activityCounts: z.array(
      z.object({
        action: z.string(),
        count: z.number().int(),
        firstAt: z.string(),
        lastAt: z.string(),
      })
    ),
  }),
  ipsIncluded: z.boolean(),
  ipRevealApprovalId: z.string().nullable(),
  signIns: z.array(klecxDisputeEvidenceSignInSchema),
});
export type KlecxDisputeEvidence = z.infer<typeof klecxDisputeEvidenceSchema>;
