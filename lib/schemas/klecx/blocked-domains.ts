import { z } from "zod";

/** Mirrors Klecx's `adminBlockedDomainDto` (`lib/schemas/admin/responses.ts`, Step 4.7). */
export const klecxBlockedDomainSchema = z.object({
  domain: z.string(),
  reason: z.string(),
  addedByAdminId: z.string().nullable(),
  createdAt: z.string(),
});
export type KlecxBlockedDomain = z.infer<typeof klecxBlockedDomainSchema>;

/** Mirrors Klecx's `adminBlockedDomainListDto` (Step 4.7). */
export const klecxBlockedDomainListSchema = z.object({
  items: z.array(klecxBlockedDomainSchema),
  builtIn: z.array(z.string()),
});
export type KlecxBlockedDomainList = z.infer<
  typeof klecxBlockedDomainListSchema
>;

/** Mirrors Klecx's `adminRemoveBlockedDomainDto` (Step 4.7). */
export const klecxRemoveBlockedDomainSchema = z.object({
  ok: z.literal(true),
  domain: z.string(),
});
export type KlecxRemoveBlockedDomain = z.infer<
  typeof klecxRemoveBlockedDomainSchema
>;
