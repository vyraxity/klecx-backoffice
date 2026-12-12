import { z } from "zod";

/**
 * Step 4.2 — Klecx's answers for the account actions (mirrors of
 * `lib/schemas/admin/responses.ts` in Klecx). Nothing here is content.
 */
const iso = z.string();

/** `POST /users/:id/suspend`. */
export const klecxSuspendResultSchema = z.object({
  suspendedAt: iso,
  creditsFrozen: z.boolean(),
});

/** `unsuspend`, `freeze-credits`, `unfreeze-credits`. */
export const klecxOkSchema = z.object({ ok: z.literal(true) });

/** `reset-username-limit`. */
export const klecxSuccessSchema = z.object({ success: z.literal(true) });

/** `reset-two-factor`. */
export const klecxResetTwoFactorSchema = z.object({
  ok: z.literal(true),
  wasEnabled: z.boolean(),
});

/** `revoke-sessions`. */
export const klecxRevokeSessionsSchema = z.object({
  revoked: z.number().int().min(0),
});

/** `rename-username`. */
export const klecxRenameUsernameSchema = z.object({
  previous: z.string().max(64).nullable(),
  username: z.string().max(64),
});

/** `GET /users/reserved-username-conflicts`. */
export const klecxReservedUsernameConflictsSchema = z.object({
  checked: z.number().int(),
  items: z.array(
    z.object({
      id: z.string().max(128),
      username: z.string().max(64).nullable(),
      reservedName: z.string().max(64),
      createdAt: iso,
    })
  ),
});

export type KlecxReservedUsernameConflicts = z.infer<
  typeof klecxReservedUsernameConflictsSchema
>;
