import { z } from "zod";

/**
 * Step 6.4 — background jobs. Mirrors Klecx's allow-list DTOs in
 * `lib/schemas/admin/jobs.ts` (`adminJobListDto`, `adminJobRunsDto`,
 * `adminRunJobDto`). A run's counters come as `[{ name, value }]`.
 */

const iso = z.string();
const jobCount = z.object({ name: z.string(), value: z.union([z.number(), z.boolean()]) });

export const klecxJobRunSchema = z.object({
  id: z.string(),
  status: z.enum(["RUNNING", "SUCCEEDED", "FAILED", "SKIPPED"]),
  startedAt: iso,
  finishedAt: iso.nullable(),
  durationMs: z.number().nullable(),
  counts: z.array(jobCount),
  more: z.boolean(),
  errorCode: z.string().nullable(),
});

export const klecxJobSchema = z.object({
  job: z.string(),
  // A group Klecx adds later still parses (shown as-is).
  group: z.string(),
  intervalMinutes: z.number(),
  erasesData: z.boolean(),
  state: z.enum(["running", "stuck", "failed", "overdue", "never_run", "ok"]),
  lastRun: klecxJobRunSchema.nullable(),
  lastSuccessAt: iso.nullable(),
  failedLast24h: z.number(),
  leaseUntil: iso.nullable(),
  overdueAt: iso.nullable(),
});

export const klecxJobListSchema = z.object({
  items: z.array(klecxJobSchema),
  thresholds: z.object({ stuckMinutes: z.number(), overdueIntervals: z.number() }),
  checkedAt: iso,
});

export const klecxJobRunsSchema = z.object({
  job: z.string(),
  items: z.array(klecxJobRunSchema),
  nextCursor: z.string().nullable(),
});

export const klecxRunJobSchema = z.object({
  job: z.string(),
  status: z.enum(["SUCCEEDED", "FAILED", "SKIPPED"]),
  runId: z.string().nullable(),
  counts: z.array(jobCount),
  more: z.boolean(),
  errorCode: z.string().nullable(),
  durationMs: z.number(),
  replayed: z.boolean(),
});

export type KlecxJob = z.infer<typeof klecxJobSchema>;
export type KlecxJobRun = z.infer<typeof klecxJobRunSchema>;
export type KlecxJobList = z.infer<typeof klecxJobListSchema>;
export type KlecxJobRuns = z.infer<typeof klecxJobRunsSchema>;
export type KlecxRunJob = z.infer<typeof klecxRunJobSchema>;
