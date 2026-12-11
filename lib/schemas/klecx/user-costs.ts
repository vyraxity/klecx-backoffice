import { z } from "zod";

/**
 * Klecx `adminUserCostsDto` (`GET /api/v1/admin/users/:id/costs`, Step 3.2):
 * one person's AI costs in micro-USD (JSON numbers, converted with `BigInt()`
 * before `Money`), split into calls they paid for and calls in other people's
 * workspaces. Built for the person page's Costs tab (Step 4.1).
 */

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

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

const split = {
  paidByUser: klecxUserCostTotalsSchema,
  inOtherWorkspaces: klecxUserCostTotalsSchema,
};

export const klecxUserCostsSchema = z.object({
  userId: z.string(),
  billedAccountId: z.string().nullable(),
  plan: z.string(),
  range: z.object({ from: day, to: day, days: z.number() }),
  ...split,
  daily: z.array(z.object({ day, ...split })),
  byKind: z.array(z.object({ kind: z.string().max(50), ...split })),
  byModel: z.array(z.object({ modelKey: z.string().max(100), ...split })),
});
export type KlecxUserCosts = z.infer<typeof klecxUserCostsSchema>;
