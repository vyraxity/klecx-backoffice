import { z } from "zod";

/**
 * Zod schemas mirroring Klecx's Step 3.2 admin cost & usage response DTOs
 * (`lib/schemas/admin/responses.ts` in `vyraxity/klecx`).
 *
 * Money fields arrive as integer micro-USD JSON numbers (1 USD = 1,000,000);
 * convert via `BigInt(Math.round(n))` before formatting with `Money` / `formatMicroUsd`.
 */

const dayStr = z.string();
const nullableNumber = z.number().nullable();

export const klecxDateRangeSchema = z.object({
  from: dayStr,
  to: dayStr,
  days: z.number(),
});

export const klecxCostMetricsSchema = z.object({
  calls: z.number(),
  failedCalls: z.number(),
  inputTokens: z.number(),
  outputTokens: z.number(),
  thoughtTokens: z.number(),
  audioInputTokens: z.number(),
  searches: z.number(),
  searchQueries: z.number(),
  audioSeconds: z.number(),
  images: z.number(),
  providerCostMicroUsd: z.number(),
  creditsCharged: z.number(),
  listValueMicroUsd: z.number(),
  realizedValueMicroUsd: z.number(),
  marginMicroUsd: z.number(),
});
export type KlecxCostMetrics = z.infer<typeof klecxCostMetricsSchema>;

export const klecxCostPeriodSummarySchema = klecxCostMetricsSchema.extend({
  from: dayStr,
  to: dayStr,
  days: z.number(),
  marginPct: nullableNumber,
  listMarginMicroUsd: z.number(),
  listMarginPct: nullableNumber,
  grossRevenueMicroUsd: z.number(),
  taxMicroUsd: z.number(),
  refundsMicroUsd: z.number(),
  netRevenueBeforeFeesMicroUsd: z.number(),
  providerFeeMicroUsd: nullableNumber,
  paymentCount: z.number(),
  refundCount: z.number(),
  disputeCount: z.number(),
  breakageMicroUsd: z.number(),
});
export type KlecxCostPeriodSummary = z.infer<typeof klecxCostPeriodSummarySchema>;

export const klecxCostSummarySchema = z.object({
  range: klecxDateRangeSchema,
  current: klecxCostPeriodSummarySchema,
  previous: klecxCostPeriodSummarySchema,
  searches: z.object({
    month: z.string(),
    monthToDateRequests: z.number(),
    monthToDateQueries: z.number(),
    freeRequestsPerMonth: z.number(),
    freeRequestsRemaining: z.number(),
    today: dayStr,
    todayRequests: z.number(),
    dailyRequestCap: z.number(),
  }),
});
export type KlecxCostSummary = z.infer<typeof klecxCostSummarySchema>;

export const klecxCostGroupBySchema = z.enum(["none", "kind", "model", "plan"]);
export type KlecxCostGroupBy = z.infer<typeof klecxCostGroupBySchema>;

export const klecxCostTimeseriesDaySchema = klecxCostMetricsSchema.extend({
  day: dayStr,
  grossRevenueMicroUsd: z.number(),
  refundsMicroUsd: z.number(),
  groups: z.record(z.string(), klecxCostMetricsSchema).optional(),
});
export type KlecxCostTimeseriesDay = z.infer<typeof klecxCostTimeseriesDaySchema>;

export const klecxCostTimeseriesSchema = z.object({
  range: klecxDateRangeSchema,
  groupBy: klecxCostGroupBySchema,
  days: z.array(klecxCostTimeseriesDaySchema),
});
export type KlecxCostTimeseries = z.infer<typeof klecxCostTimeseriesSchema>;

export const klecxCostBreakdownBySchema = z.enum(["kind", "model", "plan"]);
export type KlecxCostBreakdownBy = z.infer<typeof klecxCostBreakdownBySchema>;

export const klecxCostBreakdownRowSchema = klecxCostMetricsSchema.extend({
  key: z.string(),
  avgCostPerCallMicroUsd: nullableNumber,
  costPer1kOutputTokensMicroUsd: nullableNumber,
  marginPct: nullableNumber,
  listMarginPct: nullableNumber,
  costSharePct: nullableNumber,
});
export type KlecxCostBreakdownRow = z.infer<typeof klecxCostBreakdownRowSchema>;

export const klecxCostBreakdownSchema = z.object({
  range: klecxDateRangeSchema,
  by: klecxCostBreakdownBySchema,
  totals: klecxCostMetricsSchema.extend({
    marginPct: nullableNumber,
    listMarginPct: nullableNumber,
  }),
  rows: z.array(klecxCostBreakdownRowSchema),
});
export type KlecxCostBreakdown = z.infer<typeof klecxCostBreakdownSchema>;

export const klecxUnitEconomicsRowSchema = z.object({
  plan: z.string(),
  interval: z.string().nullable(),
  planPriceMonthlyMicroUsd: z.number(),
  planCreditsPerMonth: z.number(),
  payingAccounts: z.number(),
  activeAccounts: z.number(),
  grossRevenueMicroUsd: z.number(),
  refundsMicroUsd: z.number(),
  netRevenueBeforeFeesMicroUsd: z.number(),
  paymentCount: z.number(),
  revenuePerAccountMicroUsd: nullableNumber,
  totalProviderCostMicroUsd: z.number(),
  totalRealizedValueMicroUsd: z.number(),
  totalCreditsCharged: z.number(),
  providerCostMeanMicroUsd: nullableNumber,
  providerCostMedianMicroUsd: nullableNumber,
  providerCostP95MicroUsd: nullableNumber,
  marginPerAccountMicroUsd: nullableNumber,
  realizedMarginPerAccountMicroUsd: nullableNumber,
  accountsOverPaymentCount: z.number(),
});
export type KlecxUnitEconomicsRow = z.infer<typeof klecxUnitEconomicsRowSchema>;

export const klecxCostUnitEconomicsSchema = z.object({
  range: klecxDateRangeSchema,
  rows: z.array(klecxUnitEconomicsRowSchema),
});
export type KlecxCostUnitEconomics = z.infer<typeof klecxCostUnitEconomicsSchema>;

export const klecxTopAccountRowSchema = z.object({
  billedAccountId: z.string(),
  userId: z.string().nullable(),
  email: z.string().nullable(),
  plan: z.string(),
  interval: z.string().nullable(),
  calls: z.number(),
  providerCostMicroUsd: z.number(),
  creditsCharged: z.number(),
  listValueMicroUsd: z.number(),
  realizedValueMicroUsd: z.number(),
  marginMicroUsd: z.number(),
});
export type KlecxTopAccountRow = z.infer<typeof klecxTopAccountRowSchema>;

export const klecxTopAccountsSchema = z.object({
  range: klecxDateRangeSchema,
  limit: z.number(),
  hasPii: z.boolean(),
  accounts: z.array(klecxTopAccountRowSchema),
});
export type KlecxTopAccounts = z.infer<typeof klecxTopAccountsSchema>;

export const klecxUserCostTotalsSchema = z.object({
  calls: z.number(),
  failedCalls: z.number(),
  providerCostMicroUsd: z.number(),
  creditsCharged: z.number(),
  listValueMicroUsd: z.number(),
  realizedValueMicroUsd: z.number(),
  marginMicroUsd: z.number(),
});
export type KlecxUserCostTotals = z.infer<typeof klecxUserCostTotalsSchema>;

export const klecxUserCostsSchema = z.object({
  userId: z.string(),
  billedAccountId: z.string().nullable(),
  plan: z.string(),
  range: klecxDateRangeSchema,
  paidByUser: klecxUserCostTotalsSchema,
  inOtherWorkspaces: klecxUserCostTotalsSchema,
  daily: z.array(
    z.object({
      day: dayStr,
      paidByUser: klecxUserCostTotalsSchema,
      inOtherWorkspaces: klecxUserCostTotalsSchema,
    })
  ),
  byKind: z.array(
    z.object({
      kind: z.string(),
      paidByUser: klecxUserCostTotalsSchema,
      inOtherWorkspaces: klecxUserCostTotalsSchema,
    })
  ),
  byModel: z.array(
    z.object({
      modelKey: z.string(),
      paidByUser: klecxUserCostTotalsSchema,
      inOtherWorkspaces: klecxUserCostTotalsSchema,
    })
  ),
});
export type KlecxUserCosts = z.infer<typeof klecxUserCostsSchema>;

export const klecxUsageSnapshotDaySchema = z.object({
  day: dayStr,
  captured: z.boolean(),
  storage: z
    .object({
      attachmentBytes: z.number(),
      attachmentCount: z.number(),
      speechCacheBytes: z.number(),
      speechCacheEntries: z.number(),
      speechCacheSeconds: z.number(),
      exportBytes: z.number(),
      supportScreenshotBytes: z.number(),
      totalBytes: z.number(),
    })
    .nullable(),
  emails: z.object({
    total: z.number(),
    notification: z.number(),
    authAndTransactional: z.number(),
  }),
  accounts: z.object({
    active: z.number(),
    payingTotal: nullableNumber,
    payingByPlan: z
      .object({
        LITE: z.number(),
        STANDARD: z.number(),
        PRO: z.number(),
      })
      .nullable(),
    payingByPlanInterval: z
      .object({
        LITE: z.object({ month: z.number(), year: z.number() }),
        STANDARD: z.object({ month: z.number(), year: z.number() }),
        PRO: z.object({ month: z.number(), year: z.number() }),
      })
      .nullable(),
  }),
});
export type KlecxUsageSnapshotDay = z.infer<typeof klecxUsageSnapshotDaySchema>;

export const klecxUsageSnapshotSchema = z.object({
  range: klecxDateRangeSchema,
  latest: klecxUsageSnapshotDaySchema.nullable(),
  days: z.array(klecxUsageSnapshotDaySchema),
});
export type KlecxUsageSnapshot = z.infer<typeof klecxUsageSnapshotSchema>;
