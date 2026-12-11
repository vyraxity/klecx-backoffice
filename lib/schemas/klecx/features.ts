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
