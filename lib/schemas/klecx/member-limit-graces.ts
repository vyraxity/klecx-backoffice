import { z } from "zod";

/**
 * Zod mirrors of Klecx's Step 4.6 collaborator-limit grace DTOs
 * (`lib/schemas/admin/responses.ts` in Klecx).
 */

export const MEMBER_LIMIT_GRACE_STATES = ["active", "enforced"] as const;
export type MemberLimitGraceState = (typeof MEMBER_LIMIT_GRACE_STATES)[number];

export const klecxMemberLimitGraceItemSchema = z.object({
  id: z.string(),
  ownerId: z.string(),
  ownerName: z.string().nullable(),
  ownerEmail: z.string(),
  ownerEmailMasked: z.boolean(),
  plan: z.enum(["FREE", "LITE", "STANDARD", "PRO"]),
  collaborators: z.number().int(),
  limit: z.number().int(),
  currentLimit: z.number().int(),
  suspendedMembersCount: z.number().int(),
  state: z.enum(MEMBER_LIMIT_GRACE_STATES),
  graceEndsAt: z.string(),
  enforcedAt: z.string().nullable(),
  createdAt: z.string(),
});

export type KlecxMemberLimitGraceItem = z.infer<typeof klecxMemberLimitGraceItemSchema>;

export const klecxMemberLimitGracesSchema = z.object({
  items: z.array(klecxMemberLimitGraceItemSchema),
  counts: z.object({
    active: z.number().int(),
    enforced: z.number().int(),
  }),
  nextCursor: z.string().nullable(),
  hasPii: z.boolean(),
});

export type KlecxMemberLimitGraces = z.infer<typeof klecxMemberLimitGracesSchema>;

export const klecxExtendMemberLimitGraceSchema = z.object({
  ownerId: z.string(),
  limit: z.number().int(),
  previousGraceEndsAt: z.string(),
  graceEndsAt: z.string(),
  daysAdded: z.number().int(),
});

export type KlecxExtendMemberLimitGrace = z.infer<typeof klecxExtendMemberLimitGraceSchema>;

export const klecxRestoreMemberLimitGraceSchema = z.object({
  ownerId: z.string(),
  restoredCount: z.number().int(),
});

export type KlecxRestoreMemberLimitGrace = z.infer<typeof klecxRestoreMemberLimitGraceSchema>;
