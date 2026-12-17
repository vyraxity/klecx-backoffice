import { z } from "zod";

/**
 * Step 5.2 — Klecx's answers for a person's credits (mirrors of
 * `lib/schemas/admin/credits.ts` in Klecx): balances, ledger reason codes,
 * usage numbers and ids. No workspace titles; member names only with
 * `users.pii` (Klecx sends null otherwise).
 */
const iso = z.string();

export const CREDIT_CATEGORIES = [
  "lost_payment",
  "outage_compensation",
  "support_gesture",
  "correction",
  "other",
] as const;
export type CreditCategory = (typeof CREDIT_CATEGORIES)[number];

export const CREDIT_CATEGORY_LABELS: Record<CreditCategory, string> = {
  lost_payment: "Lost payment",
  outage_compensation: "Outage compensation",
  support_gesture: "Support gesture",
  correction: "Correction",
  other: "Other",
};

export const CREDIT_HISTORY_TYPES = [
  "all",
  "usage",
  "grants",
  "other",
] as const;
export type CreditHistoryType = (typeof CREDIT_HISTORY_TYPES)[number];

const balance = z.object({
  plan: z.number(),
  topup: z.number(),
  total: z.number(),
});

/** `GET /users/:id/credits`. */
export const klecxUserCreditsSchema = z.object({
  userId: z.string(),
  hasAccount: z.boolean(),
  balance,
  frozen: z.object({ at: iso, reason: z.string().nullable() }).nullable(),
  effectivePlan: z.string(),
  allowance: z.object({
    plan: z.string(),
    credits: z.number(),
    key: z.string().nullable(),
    since: iso.nullable(),
  }),
  nextGrant: z.object({
    kind: z.string(),
    amount: z.number().nullable(),
    resetsAt: iso.nullable(),
    explanation: z.string(),
  }),
  recent: z.array(
    z.object({
      id: z.string(),
      at: iso,
      type: z.string(),
      reason: z.string().nullable(),
      planDelta: z.number(),
      topupDelta: z.number(),
      planAfter: z.number(),
      topupAfter: z.number(),
    })
  ),
});
export type KlecxUserCredits = z.infer<typeof klecxUserCreditsSchema>;

/** `GET /users/:id/credit-history?cursor&type&limit`. */
export const klecxCreditHistorySchema = z.object({
  entries: z.array(
    z.object({
      id: z.string(),
      at: iso,
      type: z.enum(["usage", "grant", "expire", "refund", "adjust"]),
      label: z.string(),
      amount: z.number(),
      balanceAfter: z.number(),
      modelKey: z.string().nullable(),
      byOther: z.boolean(),
    })
  ),
  nextCursor: z.string().nullable(),
});
export type KlecxCreditHistory = z.infer<typeof klecxCreditHistorySchema>;
export type KlecxCreditHistoryEntry = KlecxCreditHistory["entries"][number];

/** `GET /users/:id/usage/summary?period`. */
export const klecxUsageSummarySchema = z.object({
  period: z.enum(["current", "prev"]),
  periodStart: iso.nullable(),
  periodEnd: iso.nullable(),
  hasPreviousPeriod: z.boolean(),
  plan: z.string(),
  allowance: z.number(),
  used: z.number(),
  remaining: z.number(),
  topup: z.number(),
  resetsAt: iso.nullable(),
  byKind: z.array(z.object({ kind: z.string(), credits: z.number() })),
  webSearch: z.object({ credits: z.number(), searches: z.number() }),
  transcriptionSeconds: z.number(),
  byModel: z.array(z.object({ modelKey: z.string(), credits: z.number() })),
  generations: z.number(),
  dailyCap: z.object({ used: z.number(), cap: z.number() }),
});
export type KlecxUsageSummary = z.infer<typeof klecxUsageSummarySchema>;

/** `GET /users/:id/usage/timeseries?from&to`. */
export const klecxUsageTimeseriesSchema = z.object({
  points: z.array(
    z.object({ day: z.string(), credits: z.number(), generations: z.number() })
  ),
});
export type KlecxUsageTimeseries = z.infer<typeof klecxUsageTimeseriesSchema>;

/** `GET /users/:id/usage/by-member?period`. */
export const klecxUsageByMemberSchema = z.object({
  members: z.array(
    z.object({
      userId: z.string(),
      name: z.string().nullable(),
      username: z.string().nullable(),
      isAccountOwner: z.boolean(),
      prompts: z.number(),
      asks: z.number(),
      other: z.number(),
      total: z.number(),
    })
  ),
});
export type KlecxUsageByMember = z.infer<typeof klecxUsageByMemberSchema>;

/** `POST /users/:id/credits/adjust`. */
export const klecxAdjustCreditsSchema = z.object({
  ledgerId: z.string(),
  delta: z.number(),
  category: z.enum(CREDIT_CATEGORIES),
  balance,
  replayed: z.boolean(),
  approvalId: z.string().nullable(),
});
export type KlecxAdjustCredits = z.infer<typeof klecxAdjustCreditsSchema>;

/** Readable labels for Klecx's usage kinds and history reason keys. */
export const USAGE_KIND_LABELS: Record<string, string> = {
  text: "Answers",
  images: "Images",
  asks: "Asks",
  reviews: "Reviews",
  transcription: "Voice input",
  speech: "Read-aloud",
  other: "Other",
};

export const HISTORY_LABELS: Record<string, string> = {
  signupGrant: "Sign-up allowance",
  monthlyAllowance: "Monthly allowance",
  planAllowance: "Plan allowance (payment)",
  planUpgrade: "Plan upgrade",
  planEnded: "Plan ended: Free allowance",
  grant: "Grant",
  expiredPlanEnded: "Expired (plan ended)",
  expired: "Expired",
  refund: "Refund",
  adjustment: "Adjustment",
};
