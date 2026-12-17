import { z } from "zod";

/**
 * Mirrors Klecx's Step 3.5 monitoring thresholds and AI budget DTOs
 * (`lib/schemas/admin/responses.ts` in `vyraxity/klecx`).
 */

export const klecxAccountCostUsdSchema = z.object({
  FREE: z.number(),
  LITE: z.number(),
  STANDARD: z.number(),
  PRO: z.number(),
});

export const klecxThresholdValuesSchema = z.object({
  providerMinCalls: z.number(),
  providerFailureRate: z.number(),
  providerQuotaCount: z.number(),
  accountCostUsd: klecxAccountCostUsdSchema,
  costToRevenue: z.number(),
  limitAbuseDays: z.number(),
  stuckMinutes: z.number(),
  dbConnectionShare: z.number(),
  webhookStuckMinutes: z.number(),
  searchCapShare: z.number(),
  jobStuckMinutes: z.number(),
  jobOverdueIntervals: z.number(),
  costDailySpikeMultiplier: z.number(),
  costDailySpikeMinUsd: z.number(),
  accountCostSpikeUsd: z.number(),
  planMarginMinCalls: z.number(),
  monthlyAiBudgetMicroUsd: z.number().nullable(),
});

export const klecxMonitoringThresholdsSchema = z.object({
  thresholds: klecxThresholdValuesSchema,
  defaults: klecxThresholdValuesSchema,
  updatedAt: z.string().nullable(),
});

export const klecxAiBudgetSchema = z.object({
  monthlyAiBudgetMicroUsd: z.number().nullable(),
  updatedAt: z.string().nullable(),
});

export type KlecxThresholdValues = z.infer<typeof klecxThresholdValuesSchema>;
export type KlecxMonitoringThresholds = z.infer<
  typeof klecxMonitoringThresholdsSchema
>;
export type KlecxAiBudget = z.infer<typeof klecxAiBudgetSchema>;
