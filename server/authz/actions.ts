import "server-only";
import {
  actorFor,
  Refused,
  type Actor,
  type RefusalCode,
} from "@/server/authz/permissions";
import { KlecxError } from "@/server/klecx/client";
import { errInfo, log } from "@/server/log";
import { db } from "@/server/db/client";

/**
 * What console server actions return. `step_up_required` makes the form ask
 * for an authenticator code (`useAdminAction()`), then send the action again.
 */
export type ActionResult<T = undefined> =
  | { ok: true; value: T }
  | { ok: false; error: RefusalCode | "unexpected"; message: string };

/**
 * Runs a console write as the signed-in admin (redirects to sign-in when the
 * session is gone). Services check the permission, step-up and guards; this
 * turns their refusals into a result the form can show.
 */
export async function runAdminAction<T>(
  fn: (actor: Actor) => Promise<T>
): Promise<ActionResult<T>> {
  const actor = await actorFor();
  const startedAt = new Date(Date.now() - 60_000);
  try {
    const value = await fn(actor);
    await checkActionAudited(actor, startedAt);
    return { ok: true, value };
  } catch (err) {
    if (err instanceof Refused)
      return { ok: false, error: err.code, message: err.message };
    if (err instanceof KlecxError) {
      log.warn(
        {
          adminId: actor.id,
          requestId: err.requestId,
          klecxStatus: err.status,
          klecxCode: err.code,
        },
        "admin_action_klecx_error"
      );
      return {
        ok: false,
        error: "unexpected",
        message: `${err.message} (request ${err.requestId})`,
      };
    }
    log.error(
      { err: errInfo(err), adminId: actor.id, requestId: actor.requestId },
      "admin_action_failed"
    );
    return {
      ok: false,
      error: "unexpected",
      message: `Something went wrong (request ${actor.requestId}).`,
    };
  }
}

/** Step 7.1: a console action that ran without writing an audit row (tests only). */
export class ActionNotAuditedError extends Error {
  constructor() {
    super("Admin action wrote no admin_audit_log row");
    this.name = "ActionNotAuditedError";
  }
}

/**
 * Step 7.1 — every write is audited (guide A7 rule 5). After a console action
 * succeeds, a row of this admin with this request's id must exist (the
 * services and the Klecx client write it with `actor.requestId`). In tests a
 * missing row fails the action, so every test that runs an action checks it;
 * elsewhere the change is already made, so it is logged as an error instead.
 */
export async function checkActionAudited(
  actor: Actor,
  since: Date
): Promise<void> {
  const row = await db.adminAuditLog.findFirst({
    // `createdAt` keeps the lookup on the (admin_id, created_at) index.
    where: { adminId: actor.id, requestId: actor.requestId, createdAt: { gte: since } },
    select: { id: true },
  });
  if (row) return;
  if (process.env.NODE_ENV === "test") throw new ActionNotAuditedError();
  log.error(
    { adminId: actor.id, requestId: actor.requestId },
    "admin_action_not_audited"
  );
}
