import { z } from "zod";

/**
 * Klecx's person routes (Step 4.1; the allow-lists are `lib/schemas/admin/responses.ts`
 * in Klecx). Personal fields are null (or a masked email) when the token lacks
 * `users.pii`. No content, no workspace or project titles.
 */

const iso = z.string();
const id = z.string().max(200);

export const klecxAuditEntrySchema = z.object({
  id,
  createdAt: iso,
  action: z.string().max(100),
  actorType: z.enum(["USER", "ADMIN", "SYSTEM"]),
  actorUserId: id.nullable(),
  adminId: id.nullable(),
  adminEmail: z.string().max(320).nullable(),
  targetId: id.nullable(),
  reason: z.string().max(500).nullable(),
  ids: z.record(z.string(), z.string()),
});
export type KlecxAuditEntry = z.infer<typeof klecxAuditEntrySchema>;

export const klecxUserAuditPageSchema = z.object({
  items: z.array(klecxAuditEntrySchema),
  nextCursor: id.nullable(),
});

export const klecxUserSearchResultSchema = z.object({
  id,
  email: z.string().max(320),
  emailMasked: z.boolean(),
  username: z.string().max(100).nullable(),
  plan: z.string().max(20),
  status: z.object({
    deleted: z.boolean(),
    suspended: z.boolean(),
    creditsFrozen: z.boolean(),
    disputed: z.boolean(),
  }),
  createdAt: iso,
  matchedBy: z.enum([
    "id",
    "email",
    "username",
    "customer_id",
    "subscription_id",
    "email_prefix",
  ]),
});
export type KlecxUserSearchResult = z.infer<typeof klecxUserSearchResultSchema>;

export const klecxUserSearchSchema = z.object({
  items: z.array(klecxUserSearchResultSchema),
  truncated: z.boolean(),
});

export const klecxUserDetailSchema = z.object({
  id,
  createdAt: iso,
  pii: z.boolean(),
  profile: z.object({
    name: z.string().max(200).nullable(),
    email: z.string().max(320),
    emailMasked: z.boolean(),
    username: z.string().max(100).nullable(),
  }),
  account: z.object({
    emailVerified: z.boolean(),
    role: z.string().max(20),
    lastSignInAt: iso.nullable(),
    activeSessions: z.number(),
  }),
  state: z.object({
    deletedAt: iso.nullable(),
    deletion: z
      .object({ requestedAt: iso, purgeAfter: iso, purgedAt: iso.nullable() })
      .nullable(),
    suspendedAt: iso.nullable(),
    suspendedReason: z.string().max(500).nullable(),
    creditsFrozenAt: iso.nullable(),
    creditsFrozenReason: z.string().max(500).nullable(),
    twoFactorEnabled: z.boolean(),
    twoFactorLockedUntil: iso.nullable(),
    /**
     * Step 4.2: username changes used (a person may change it once). Optional
     * so the page still loads against a Klecx without Step 4.2.
     */
    usernameChangeCount: z.number().int().min(0).optional(),
  }),
  signInMethods: z.array(z.string().max(50)).nullable(),
  subscription: z
    .object({
      plan: z.string().max(20),
      interval: z.string().max(20),
      status: z.string().max(20),
      currentPeriodStart: iso.nullable(),
      currentPeriodEnd: iso.nullable(),
      cancelAtPeriodEnd: z.boolean(),
      providerCustomerId: id.nullable(),
      providerSubscriptionId: id.nullable(),
      lastEventAt: iso.nullable(),
    })
    .nullable(),
  effectivePlan: z.string().max(20),
  generationBlocked: z.boolean(),
  credits: z
    .object({
      planBalance: z.number(),
      topupBalance: z.number(),
      total: z.number(),
      allowancePlan: z.string().max(20),
      allowanceKey: z.string().max(300).nullable(),
    })
    .nullable(),
  counts: z.object({
    ownedWorkspaces: z.number(),
    ownedProjects: z.number(),
    workspaceMemberships: z.number(),
    projectMemberships: z.number(),
    collaborators: z.number(),
    collaboratorLimit: z.number(),
    supportTickets: z.number(),
    dataExports: z.number(),
  }),
  collaboratorGrace: z
    .object({
      limit: z.number(),
      graceEndsAt: iso,
      enforcedAt: iso.nullable(),
      active: z.boolean(),
    })
    .nullable(),
  recentAudit: z.array(klecxAuditEntrySchema),
});
export type KlecxUserDetail = z.infer<typeof klecxUserDetailSchema>;

export const klecxSignInIpsSchema = z.object({
  approvalId: id,
  items: z.array(
    z.object({
      ipAddress: z.string().max(100).nullable(),
      userAgent: z.string().max(300).nullable(),
      deviceLabel: z.string().max(200).nullable(),
      country: z.string().max(10).nullable(),
      client: z.string().max(50).nullable(),
      createdAt: iso,
      lastActiveAt: iso,
      expiresAt: iso,
      active: z.boolean(),
    })
  ),
});
export type KlecxSignInIps = z.infer<typeof klecxSignInIpsSchema>;
