import "server-only";
import { randomUUID } from "node:crypto";
import { authorize, Refused, type Actor } from "@/server/authz/permissions";
import { klecxFor } from "@/server/klecx/client";
import { KLECX_USER_ID } from "@/server/services/people";
import { REASON_MAX, REASON_MIN } from "@/lib/people/account-actions";
import {
  klecxExtendMemberLimitGraceSchema,
  klecxMemberLimitGracesSchema,
  klecxRestoreMemberLimitGraceSchema,
  MEMBER_LIMIT_GRACE_STATES,
  type KlecxMemberLimitGraces,
  type MemberLimitGraceState,
} from "@/lib/schemas/klecx/member-limit-graces";

/**
 * Collaborator-limit grace periods (guide Step 4.6, `ADMIN_CONSOLE.md` §8).
 *
 * - `listMemberLimitGraces()` (`users.read`): active and enforced grace periods.
 * - `extendMemberLimitGrace()` (`collaborators.manage`): extend an active grace
 *   by 1–30 days (audited `user.member_limit_grace_extended`).
 * - `restoreMemberLimit()` (`collaborators.manage`): restore plan-limit
 *   suspended collaborators within the owner's current plan limit and clear
 *   the grace record (audited `user.member_limit_restored`).
 */

export const MAX_GRACE_EXTENSION_DAYS = 30;

function cleanReason(reason: unknown): string {
  const r = typeof reason === "string" ? reason.trim() : "";
  if (r.length < REASON_MIN || r.length > REASON_MAX) {
    throw new Refused(
      "invalid",
      `Give a reason between ${REASON_MIN} and ${REASON_MAX} characters.`
    );
  }
  return r;
}

function checkUserId(userId: string) {
  if (!KLECX_USER_ID.test(userId)) {
    throw new Refused("not_found", "Unknown person.");
  }
}

export type MemberLimitGraceFilters = {
  state?: MemberLimitGraceState;
  cursor?: string;
};

export function parseMemberLimitGraceFilters(
  sp: Record<string, string | string[] | undefined>
): MemberLimitGraceFilters {
  const one = (k: string) =>
    typeof sp[k] === "string" ? (sp[k] as string) : undefined;
  const state = one("state");
  const cursor = one("cursor");
  return {
    ...(state && (MEMBER_LIMIT_GRACE_STATES as readonly string[]).includes(state)
      ? { state: state as MemberLimitGraceState }
      : {}),
    ...(cursor && /^[A-Za-z0-9_-]{1,128}$/.test(cursor) ? { cursor } : {}),
  };
}

/** People → Over collaborator limit (`users.read`): Klecx's grace list. */
export async function listMemberLimitGraces(
  actor: Actor,
  filters: MemberLimitGraceFilters = {}
): Promise<KlecxMemberLimitGraces> {
  await authorize(actor, "users.read", { action: "member_limit_grace.listed" });
  const qs = new URLSearchParams();
  if (filters.state) qs.set("state", filters.state);
  if (filters.cursor) qs.set("cursor", filters.cursor);
  const klecx = await klecxFor(actor);
  return klecx.get(
    `/api/v1/admin/member-limit-graces${qs.size ? `?${qs}` : ""}`,
    klecxMemberLimitGracesSchema
  );
}

type WriteBase = { userId: string; reason: string; idempotencyKey?: string };

/** Extend an active collaborator-limit grace period by 1–30 days (`collaborators.manage`). */
export async function extendMemberLimitGrace(
  actor: Actor,
  req: WriteBase & { days: number }
): Promise<{ message: string; graceEndsAt: string }> {
  await authorize(actor, "collaborators.manage", {
    action: "user.member_limit_grace_extended",
    targetType: "user",
    targetId: req.userId,
  });
  checkUserId(req.userId);
  const reason = cleanReason(req.reason);
  if (
    !Number.isInteger(req.days) ||
    req.days < 1 ||
    req.days > MAX_GRACE_EXTENSION_DAYS
  ) {
    throw new Refused(
      "invalid",
      `Choose a whole number of days between 1 and ${MAX_GRACE_EXTENSION_DAYS}.`
    );
  }
  const klecx = await klecxFor(actor);
  const res = await klecx.post(
    `/api/v1/admin/users/${encodeURIComponent(req.userId)}/member-limit-grace/extend`,
    { days: req.days, reason },
    klecxExtendMemberLimitGraceSchema,
    {
      idempotencyKey: req.idempotencyKey?.trim() || randomUUID(),
      reason,
      audit: {
        action: "user.member_limit_grace_extended",
        targetType: "user",
        targetId: req.userId,
      },
    }
  );
  const unit = res.daysAdded === 1 ? "day" : "days";
  return {
    message: `Grace period extended by ${res.daysAdded} ${unit}.`,
    graceEndsAt: res.graceEndsAt,
  };
}

/** Restore suspended collaborators within the owner's current plan limit (`collaborators.manage`). */
export async function restoreMemberLimit(
  actor: Actor,
  req: WriteBase
): Promise<{ message: string; restoredCount: number }> {
  await authorize(actor, "collaborators.manage", {
    action: "user.member_limit_restored",
    targetType: "user",
    targetId: req.userId,
  });
  checkUserId(req.userId);
  const reason = cleanReason(req.reason);
  const klecx = await klecxFor(actor);
  const res = await klecx.post(
    `/api/v1/admin/users/${encodeURIComponent(req.userId)}/member-limit-grace/restore`,
    { reason },
    klecxRestoreMemberLimitGraceSchema,
    {
      idempotencyKey: req.idempotencyKey?.trim() || randomUUID(),
      reason,
      audit: {
        action: "user.member_limit_restored",
        targetType: "user",
        targetId: req.userId,
      },
    }
  );
  const msg =
    res.restoredCount === 0
      ? "Grace period cleared. No suspended memberships fit within the owner's current plan limit."
      : res.restoredCount === 1
        ? "Restored 1 suspended membership and cleared the grace period."
        : `Restored ${res.restoredCount} suspended memberships and cleared the grace period.`;
  return { message: msg, restoredCount: res.restoredCount };
}

export type MemberLimitGraceActionRequest =
  | (WriteBase & { kind: "extend"; days: number })
  | (WriteBase & { kind: "restore" });

/** One entry point for the Over collaborator limit page's action buttons. */
export async function runMemberLimitGraceAction(
  actor: Actor,
  req: MemberLimitGraceActionRequest
): Promise<{ message: string }> {
  switch (req.kind) {
    case "extend":
      return extendMemberLimitGrace(actor, req);
    case "restore":
      return restoreMemberLimit(actor, req);
    default:
      throw new Refused("invalid", "Unknown action.");
  }
}
