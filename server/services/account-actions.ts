import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { authorize, Refused, type Actor } from "@/server/authz/permissions";
import { klecxFor } from "@/server/klecx/client";
import { KLECX_USER_ID } from "@/server/services/people";
import {
  ACCOUNT_ACTIONS,
  IDENTITY_CHECK_MAX,
  IDENTITY_CHECK_MIN,
  REASON_MAX,
  REASON_MIN,
  USERNAME_PATTERN,
  type AccountActionKind,
} from "@/lib/people/account-actions";
import {
  klecxOkSchema,
  klecxRenameUsernameSchema,
  klecxReservedUsernameConflictsSchema,
  klecxResetTwoFactorSchema,
  klecxRevokeSessionsSchema,
  klecxSuccessSchema,
  klecxSuspendResultSchema,
  type KlecxReservedUsernameConflicts,
} from "@/lib/schemas/klecx/account-actions";

/**
 * Account actions on a Klecx person (guide Step 4.2, `ADMIN_CONSOLE.md` §9,
 * §14, §20, §24). Every action:
 *
 * - checks its permission here (`authorize`, refusals audited) and, for
 *   `users.security`, a fresh step-up code (A3);
 * - needs a reason (3–500 characters), signed into Klecx's token and kept in
 *   both audit logs; reset two-factor also needs the identity-check note,
 *   which only Klecx stores (its audit metadata);
 * - goes through `klecxFor(actor)` with an idempotency key (one per form
 *   submission), which writes this app's audit row with Klecx's result.
 *
 * These act on Klecx accounts: the Owner rules of A3 are about staff accounts.
 */

export type AccountActionInput =
  | { kind: "suspend"; freezeCredits?: boolean }
  | { kind: "unsuspend" }
  | { kind: "freeze_credits" }
  | { kind: "unfreeze_credits" }
  | { kind: "reset_username_limit" }
  | { kind: "rename_username"; username: string }
  | { kind: "reset_two_factor"; identityCheck: string }
  | { kind: "revoke_sessions" };

export type AccountActionRequest = AccountActionInput & {
  userId: string;
  reason: string;
  /** One per form submission, so a retried submission never acts twice. */
  idempotencyKey?: string;
};

export type AccountActionOutcome = { kind: AccountActionKind; message: string };

function cleanReason(reason: unknown): string {
  const r = typeof reason === "string" ? reason.trim() : "";
  if (r.length < REASON_MIN || r.length > REASON_MAX)
    throw new Refused(
      "invalid",
      `Give a reason between ${REASON_MIN} and ${REASON_MAX} characters.`
    );
  return r;
}

const userPath = (userId: string, action: string) =>
  `/api/v1/admin/users/${encodeURIComponent(userId)}/${action}`;

export async function runAccountAction(
  actor: Actor,
  req: AccountActionRequest
): Promise<AccountActionOutcome> {
  const def = ACCOUNT_ACTIONS[req.kind as AccountActionKind];
  if (!def) throw new Refused("invalid", "Unknown action.");
  await authorize(actor, def.permission, {
    action: def.auditAction,
    stepUp: def.stepUp,
    targetType: "user",
    targetId: req.userId,
  });
  if (!KLECX_USER_ID.test(req.userId))
    throw new Refused("not_found", "Unknown person.");
  const reason = cleanReason(req.reason);

  const klecx = await klecxFor(actor);
  const write = {
    idempotencyKey: req.idempotencyKey?.trim() || randomUUID(),
    reason,
    audit: {
      action: def.auditAction,
      targetType: "user",
      targetId: req.userId,
    },
  };
  const post = <S extends z.ZodType>(action: string, body: unknown, schema: S) =>
    klecx.post(userPath(req.userId, action), body, schema, write);

  switch (req.kind) {
    case "suspend": {
      const r = await post(
        "suspend",
        { reason, freezeCredits: Boolean(req.freezeCredits) },
        klecxSuspendResultSchema
      );
      return {
        kind: req.kind,
        message: r.creditsFrozen
          ? "Account suspended and credits frozen."
          : "Account suspended.",
      };
    }
    case "unsuspend":
      await post("unsuspend", undefined, klecxOkSchema);
      return { kind: req.kind, message: "Account unsuspended." };
    case "freeze_credits":
      await post("freeze-credits", { reason }, klecxOkSchema);
      return { kind: req.kind, message: "Credits frozen." };
    case "unfreeze_credits":
      await post("unfreeze-credits", undefined, klecxOkSchema);
      return { kind: req.kind, message: "Credits unfrozen." };
    case "reset_username_limit":
      await post("reset-username-limit", undefined, klecxSuccessSchema);
      return {
        kind: req.kind,
        message: "The person can change their username again.",
      };
    case "rename_username": {
      const username = (req.username ?? "").trim().toLowerCase().replace(/^@/, "");
      if (!USERNAME_PATTERN.test(username))
        throw new Refused(
          "invalid",
          "A username is 3–30 characters: lowercase letters, digits and underscores, starting with a letter."
        );
      const r = await post("rename-username", { username }, klecxRenameUsernameSchema);
      return {
        kind: req.kind,
        message: `Username changed${r.previous ? ` from @${r.previous}` : ""} to @${r.username}. The person was emailed.`,
      };
    }
    case "reset_two_factor": {
      const identityCheck = (req.identityCheck ?? "").trim();
      if (
        identityCheck.length < IDENTITY_CHECK_MIN ||
        identityCheck.length > IDENTITY_CHECK_MAX
      )
        throw new Refused(
          "invalid",
          `Say how you verified the person (${IDENTITY_CHECK_MIN}–${IDENTITY_CHECK_MAX} characters).`
        );
      const r = await post(
        "reset-two-factor",
        { identityCheck },
        klecxResetTwoFactorSchema
      );
      return {
        kind: req.kind,
        message: r.wasEnabled
          ? "Two-factor removed. The person was emailed."
          : "Two-factor was already off.",
      };
    }
    case "revoke_sessions": {
      const r = await post("revoke-sessions", undefined, klecxRevokeSessionsSchema);
      return {
        kind: req.kind,
        message:
          r.revoked === 1 ? "1 session ended." : `${r.revoked} sessions ended.`,
      };
    }
  }
}

/** People → Reserved usernames (`users.read`): accounts on a name now kept for group mentions. */
export async function listReservedUsernames(
  actor: Actor
): Promise<KlecxReservedUsernameConflicts> {
  await authorize(actor, "users.read", { action: "user.reserved_usernames_listed" });
  const klecx = await klecxFor(actor);
  return klecx.get(
    "/api/v1/admin/users/reserved-username-conflicts",
    klecxReservedUsernameConflictsSchema
  );
}
