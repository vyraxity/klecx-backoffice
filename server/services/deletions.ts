import "server-only";
import { randomUUID } from "node:crypto";
import { authorize, Refused, type Actor } from "@/server/authz/permissions";
import { klecxFor } from "@/server/klecx/client";
import { KLECX_USER_ID } from "@/server/services/people";
import { deleteNotesOfErasedAccounts } from "@/server/services/user-notes";
import {
  IDENTITY_CHECK_MAX,
  IDENTITY_CHECK_MIN,
  REASON_MAX,
  REASON_MIN,
} from "@/lib/people/account-actions";
import {
  DELETION_STATUSES,
  klecxAllowExtraExportSchema,
  klecxDeletionListSchema,
  klecxPurgeSchema,
  klecxRerunExportSchema,
  klecxRestoreAccountSchema,
  klecxUserExportsSchema,
  type DeletionStatus,
  type KlecxDeletionList,
  type KlecxUserExports,
} from "@/lib/schemas/klecx/deletions";

/**
 * Deletions and data exports (guide Step 4.4, `ADMIN_CONSOLE.md` §18, §19).
 *
 * - People → Deletions: `listDeletions()` and `restoreAccount()`
 *   (`users.deletion`; the identity-check note is stored only in Klecx, like
 *   the two-factor reset's) and `eraseNow()` (`users.erase`, step-up: A3).
 * - The person's Exports tab: `listExports()`, `rerunExport()`,
 *   `allowExtraExport()` (`exports.manage`).
 *
 * Every write needs a reason (3–500 characters, signed into Klecx's token and
 * kept in both audit logs) and goes through `klecxFor(actor)` with an
 * idempotency key, which writes this app's audit row with Klecx's result.
 */

const EXPORT_ID = /^[A-Za-z0-9_-]{1,128}$/;

function cleanReason(reason: unknown): string {
  const r = typeof reason === "string" ? reason.trim() : "";
  if (r.length < REASON_MIN || r.length > REASON_MAX)
    throw new Refused(
      "invalid",
      `Give a reason between ${REASON_MIN} and ${REASON_MAX} characters.`
    );
  return r;
}

function checkUserId(userId: string) {
  if (!KLECX_USER_ID.test(userId)) throw new Refused("not_found", "Unknown person.");
}

const userPath = (userId: string, rest: string) =>
  `/api/v1/admin/users/${encodeURIComponent(userId)}/${rest}`;

export type DeletionFilters = { status?: DeletionStatus; cursor?: string };

export function parseDeletionFilters(
  sp: Record<string, string | string[] | undefined>
): DeletionFilters {
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);
  const status = one("status");
  const cursor = one("cursor");
  return {
    ...(status && (DELETION_STATUSES as readonly string[]).includes(status)
      ? { status: status as DeletionStatus }
      : {}),
    ...(cursor && /^[A-Za-z0-9_-]{1,128}$/.test(cursor) ? { cursor } : {}),
  };
}

/** People → Deletions (`users.deletion`): Klecx's account deletions, newest request first. */
export async function listDeletions(
  actor: Actor,
  filters: DeletionFilters
): Promise<KlecxDeletionList> {
  await authorize(actor, "users.deletion", { action: "user.deletions_listed" });
  const qs = new URLSearchParams();
  if (filters.status) qs.set("status", filters.status);
  if (filters.cursor) qs.set("cursor", filters.cursor);
  const klecx = await klecxFor(actor);
  return klecx.get(
    `/api/v1/admin/deletions${qs.size ? `?${qs}` : ""}`,
    klecxDeletionListSchema
  );
}

type WriteBase = { userId: string; reason: string; idempotencyKey?: string };

function writeOptions(
  req: WriteBase,
  reason: string,
  action: string,
  target: { targetType: string; targetId: string } = { targetType: "user", targetId: req.userId }
) {
  return {
    idempotencyKey: req.idempotencyKey?.trim() || randomUUID(),
    reason,
    audit: { action, ...target },
  };
}

/** Restore a deleted account on the person's behalf (`users.deletion`), like the emailed link. */
export async function restoreAccount(
  actor: Actor,
  req: WriteBase & { identityCheck: string }
): Promise<{ message: string }> {
  await authorize(actor, "users.deletion", {
    action: "user.restored",
    targetType: "user",
    targetId: req.userId,
  });
  checkUserId(req.userId);
  const reason = cleanReason(req.reason);
  const identityCheck = (req.identityCheck ?? "").trim();
  if (identityCheck.length < IDENTITY_CHECK_MIN || identityCheck.length > IDENTITY_CHECK_MAX)
    throw new Refused(
      "invalid",
      `Say how you verified the person (${IDENTITY_CHECK_MIN}–${IDENTITY_CHECK_MAX} characters).`
    );
  const klecx = await klecxFor(actor);
  await klecx.post(
    userPath(req.userId, "restore"),
    { identityCheck },
    klecxRestoreAccountSchema,
    writeOptions(req, reason, "user.restored")
  );
  return { message: "Account restored. The person was emailed and can sign in again." };
}

/**
 * Erase a deleted account now (`users.erase`, step-up), before its 30 days
 * are over (`force`), e.g. for a verified erasure request.
 */
export async function eraseNow(actor: Actor, req: WriteBase): Promise<{ message: string }> {
  await authorize(actor, "users.erase", {
    action: "user.erased",
    stepUp: true,
    targetType: "user",
    targetId: req.userId,
  });
  checkUserId(req.userId);
  const reason = cleanReason(req.reason);
  const klecx = await klecxFor(actor);
  const r = await klecx.post(
    userPath(req.userId, "purge-deleted"),
    { force: true },
    klecxPurgeSchema,
    writeOptions(req, reason, "user.erased")
  );
  // Klecx erased it: this app's notes about the person go too (the daily job
  // does the same for erases Klecx runs by itself).
  const notes = await deleteNotesOfErasedAccounts([req.userId], {
    adminId: actor.id,
    requestId: actor.requestId,
    ip: actor.ip,
  });
  const notesText = notes === 0 ? "" : notes === 1 ? " 1 internal note was deleted." : ` ${notes} internal notes were deleted.`;
  return { message: (r.purged ? "Account erased." : "The account was already erased.") + notesText };
}

/** The person's Exports tab (`exports.manage`). */
export async function listExports(actor: Actor, userId: string): Promise<KlecxUserExports> {
  await authorize(actor, "exports.manage", {
    action: "user.exports_listed",
    targetType: "user",
    targetId: userId,
  });
  checkUserId(userId);
  const klecx = await klecxFor(actor);
  return klecx.get(userPath(userId, "exports"), klecxUserExportsSchema);
}

/** Build a failed export again (`exports.manage`); the person gets the usual email when it's ready. */
export async function rerunExport(
  actor: Actor,
  req: WriteBase & { exportId: string }
): Promise<{ message: string }> {
  await authorize(actor, "exports.manage", {
    action: "user.export_rerun",
    targetType: "user",
    targetId: req.userId,
  });
  checkUserId(req.userId);
  if (!EXPORT_ID.test(req.exportId)) throw new Refused("not_found", "Unknown export.");
  const reason = cleanReason(req.reason);
  const klecx = await klecxFor(actor);
  await klecx.post(
    `/api/v1/admin/exports/${encodeURIComponent(req.exportId)}/rerun`,
    undefined,
    klecxRerunExportSchema,
    writeOptions(req, reason, "user.export_rerun")
  );
  return { message: "The export is being built again. The person is emailed when it's ready." };
}

/** Let the person's next export request skip the 24-hour limit once (`exports.manage`). */
export async function allowExtraExport(actor: Actor, req: WriteBase): Promise<{ message: string }> {
  await authorize(actor, "exports.manage", {
    action: "user.export_extra_allowed",
    targetType: "user",
    targetId: req.userId,
  });
  checkUserId(req.userId);
  const reason = cleanReason(req.reason);
  const klecx = await klecxFor(actor);
  await klecx.post(
    userPath(req.userId, "exports/allow-extra"),
    undefined,
    klecxAllowExtraExportSchema,
    writeOptions(req, reason, "user.export_extra_allowed")
  );
  return { message: "The person can request one more export now." };
}

export type DeletionActionRequest =
  | (WriteBase & { kind: "restore"; identityCheck: string })
  | (WriteBase & { kind: "erase" })
  | (WriteBase & { kind: "rerun_export"; exportId: string })
  | (WriteBase & { kind: "allow_extra_export" });

/** One entry point for the Deletions page's and the Exports tab's buttons (one server action). */
export async function runDeletionAction(
  actor: Actor,
  req: DeletionActionRequest
): Promise<{ message: string }> {
  switch (req.kind) {
    case "restore":
      return restoreAccount(actor, req);
    case "erase":
      return eraseNow(actor, req);
    case "rerun_export":
      return rerunExport(actor, req);
    case "allow_extra_export":
      return allowExtraExport(actor, req);
    default:
      throw new Refused("invalid", "Unknown action.");
  }
}
