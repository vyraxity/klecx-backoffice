import { z } from "zod";

/**
 * Step 6.2 — zod schemas mirroring Klecx's `adminMetricsDto` and
 * `adminLimitHitsDto` (`lib/schemas/admin/responses.ts` in `vyraxity/klecx`).
 * Unknown keys are stripped by default so unlisted fields never enter the UI.
 */

const iso = z.string().min(10).max(64);
const counts = z.record(z.string(), z.number());
const nullableNumber = z.number().nullable();

export const LIMIT_KINDS = [
  "DAILY_CREDIT_CAP",
  "CONCURRENCY",
  "SEARCH_CAP",
  "VOICE_CAP",
  "READ_ALOUD_CAP",
] as const;

export type LimitKind = (typeof LIMIT_KINDS)[number];

export function isLimitKind(value: string | undefined): value is LimitKind {
  return (
    value !== undefined &&
    (LIMIT_KINDS as readonly string[]).includes(value)
  );
}

export const klecxMetricsSchema = z.object({
  range: z.object({ from: iso, to: iso }),
  generations: z.object({
    total: z.number(),
    completed: z.number(),
    failed: z.number(),
    successRate: nullableNumber,
    failuresByCategory: counts,
    byKind: z.record(
      z.string(),
      z.object({
        total: z.number(),
        completed: z.number(),
        failed: z.number(),
        providerUsd: z.number(),
      })
    ),
  }),
  latencyMs: z.record(
    z.string(),
    z.object({
      count: z.number(),
      firstTokenP50: nullableNumber,
      firstTokenP95: nullableNumber,
      totalP50: nullableNumber,
      totalP95: nullableNumber,
    })
  ),
  daily: z.array(
    z.object({
      day: z.string(),
      total: z.number(),
      completed: z.number(),
      failed: z.number(),
      cancelled: z.number(),
      providerUsd: z.number(),
      revenueUsd: z.number(),
    })
  ),
  cost: z.object({
    providerUsd: z.number(),
    revenueUsd: z.number(),
    costToRevenue: nullableNumber,
  }),
  plans: z.record(
    z.string(),
    z.object({
      providerUsd: z.number(),
      revenueUsd: z.number(),
      creditsBurned: z.number(),
      creditsBurnedUsd: z.number(),
    })
  ),
  searches: z.object({
    executed: z.number(),
    queries: z.number(),
    byDay: counts,
    surchargeUsd: z.number(),
    providerUsd: z.number(),
    monthToDate: z.object({
      month: z.string(),
      requests: z.number(),
      queries: z.number(),
      freeRequests: z.number(),
      freeRemaining: z.number(),
    }),
  }),
  voice: z.object({
    transcriptionSeconds: z.number(),
    transcriptionUsd: z.number(),
    readAloudSeconds: z.number(),
    readAloudUsd: z.number(),
  }),
  reviews: z.object({
    count: z.number(),
    providerUsd: z.number(),
    avgUsd: nullableNumber,
  }),
  asks: z.object({
    generations: z.number(),
    workspaces: z.number(),
    perWorkspaceP50: nullableNumber,
    perWorkspaceMax: nullableNumber,
    depthDistribution: counts,
  }),
  notes: z.object({
    created: z.number(),
    workspaces: z.number(),
  }),
  billing: z.object({
    payments: z.number(),
    payers: z.number(),
    revenueUsd: z.number(),
    refunds: z.object({
      count: z.number(),
      amountUsd: z.number(),
      firstPurchase: z.number(),
      renewal: z.number(),
      rate: nullableNumber,
    }),
    disputes: z.object({
      count: z.number(),
      rate: nullableNumber,
    }),
    webhooks: z.object({
      failed: z.number(),
      unprocessed: z.number(),
    }),
  }),
  funnel: z.object({
    signups: z.number(),
    verified: z.number(),
    firstGeneration: z.number(),
    paid: z.number(),
  }),
  limitHits: z.record(
    z.string(),
    z.object({
      people: z.number(),
      hits: z.number(),
    })
  ),
});

export type KlecxMetrics = z.infer<typeof klecxMetricsSchema>;

export const klecxLimitHitItemSchema = z.object({
  id: z.string(),
  userId: z.string(),
  userName: z.string().nullable(),
  userEmail: z.string().nullable(),
  userEmailMasked: z.boolean(),
  plan: z.string(),
  kind: z.string(),
  day: z.string(),
  count: z.number(),
  firstAt: iso,
  lastAt: iso,
});

export type KlecxLimitHitItem = z.infer<typeof klecxLimitHitItemSchema>;

export const klecxLimitHitTopAccountSchema = z.object({
  userId: z.string(),
  userName: z.string().nullable(),
  userEmail: z.string().nullable(),
  userEmailMasked: z.boolean(),
  plan: z.string(),
  totalHits: z.number(),
  daysHit: z.number(),
  kinds: z.array(z.string()),
  lastAt: iso,
});

export type KlecxLimitHitTopAccount = z.infer<
  typeof klecxLimitHitTopAccountSchema
>;

export const klecxLimitHitsSchema = z.object({
  range: z.object({ from: iso, to: iso }),
  items: z.array(klecxLimitHitItemSchema),
  topAccounts: z.array(klecxLimitHitTopAccountSchema),
  totals: z.object({
    hits: z.number(),
    people: z.number(),
    rows: z.number(),
  }),
  nextCursor: z.string().nullable(),
  hasPii: z.boolean(),
});

export type KlecxLimitHits = z.infer<typeof klecxLimitHitsSchema>;
