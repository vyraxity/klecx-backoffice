import { z } from "zod";

/** Klecx `adminFeatureStateDto` (`GET /api/v1/admin/features`, `PUT /api/v1/admin/features/:key`). */
export const klecxFeatureStateSchema = z.object({
  key: z.string().max(100),
  enabled: z.boolean(),
  disabledByEnv: z.boolean(),
  paused: z
    .object({
      reason: z.string().max(500).nullable(),
      since: z.string(),
      byUserId: z.string().nullable(),
      byAdminId: z.string().nullable(),
    })
    .nullable(),
});
export const klecxFeatureListSchema = z.array(klecxFeatureStateSchema);

export type KlecxFeatureState = z.infer<typeof klecxFeatureStateSchema>;

/** Klecx `adminFeatureHistoryDto` (`GET /api/v1/admin/features/history`). */
export const klecxFeatureHistoryEntrySchema = z.object({
  id: z.string().max(128),
  key: z.string().max(100),
  action: z.enum(["FEATURE_PAUSED", "FEATURE_RESUMED"]),
  reason: z.string().max(500).nullable(),
  byAdminId: z.string().max(128).nullable(),
  byAdminEmail: z.string().max(320).nullable(),
  byUserId: z.string().max(128).nullable(),
  backofficeRequestId: z.string().max(128).nullable(),
  createdAt: z.string(),
});

export const klecxFeatureHistorySchema = z.object({
  items: z.array(klecxFeatureHistoryEntrySchema),
  nextCursor: z.string().max(256).nullable(),
});

export type KlecxFeatureHistoryEntry = z.infer<
  typeof klecxFeatureHistoryEntrySchema
>;
export type KlecxFeatureHistory = z.infer<typeof klecxFeatureHistorySchema>;
