import { z } from "zod";

/**
 * `GET /api/v1/admin/meta` (Klecx `adminMetaDto`, Step 2.1). Permissions are
 * plain strings here, not the catalog's enum: the contract check must be able
 * to report a permission the catalog doesn't know instead of failing to parse.
 */
export const klecxMetaSchema = z.object({
  /** Klecx's `BACKOFFICE_AUDIENCE` ("unconfigured" when unset). */
  environment: z.string().max(100),
  /** The deployed git commit, when known. */
  version: z.string().max(100).nullable(),
  permissions: z.array(z.string().max(100)).max(500),
  routes: z
    .array(
      z.object({
        method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]),
        path: z.string().max(300),
        permission: z.string().max(100).nullable(),
      })
    )
    .max(1000),
});

export type KlecxMeta = z.infer<typeof klecxMetaSchema>;
