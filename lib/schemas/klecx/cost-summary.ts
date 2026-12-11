import { z } from "zod";

/**
 * The parts of Klecx's cost answers the Monthly P&L reads (Step 3.4). Mirrors
 * Klecx `adminCostSummaryDto` and `adminUsageSnapshotDto`
 * (`lib/schemas/admin/responses.ts` there, Step 3.2); keys not listed here are
 * stripped. Money is integer micro-USD as a JSON number.
 */

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const count = z.number().int();
const nullableNumber = z.number().nullable();

const rangeSchema = z.object({ from: day, to: day, days: count });

export const klecxCostPeriodSchema = z.object({
  from: day,
  to: day,
  days: count,
  calls: count,
  failedCalls: count,
  searches: count,
  searchQueries: count,
  providerCostMicroUsd: z.number(),
  creditsCharged: z.number(),
  listValueMicroUsd: z.number(),
  realizedValueMicroUsd: z.number(),
  /** Ex-tax gross revenue (`subscription.paid`). */
  grossRevenueMicroUsd: z.number(),
  taxMicroUsd: z.number(),
  /** Ex-tax refunds (`refund.created`). */
  refundsMicroUsd: z.number(),
  netRevenueBeforeFeesMicroUsd: z.number(),
  /** Fees reported by the payment provider; null for Creem today. */
  providerFeeMicroUsd: nullableNumber,
  paymentCount: count,
  refundCount: count,
  disputeCount: count,
  breakageMicroUsd: z.number(),
});

export const klecxCostSummarySchema = z.object({
  range: rangeSchema,
  current: klecxCostPeriodSchema,
});

const snapshotDaySchema = z.object({
  day,
  captured: z.boolean(),
  storage: z.object({ totalBytes: z.number() }).nullable(),
  emails: z.object({ total: count }),
});

export const klecxUsageSnapshotSchema = z.object({
  range: rangeSchema,
  days: z.array(snapshotDaySchema).max(400),
});

export type KlecxCostPeriod = z.infer<typeof klecxCostPeriodSchema>;
export type KlecxUsageSnapshot = z.infer<typeof klecxUsageSnapshotSchema>;
