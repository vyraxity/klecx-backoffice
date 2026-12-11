import "server-only";
import {
  actorFor,
  Refused,
  type Actor,
  type RefusalCode,
} from "@/server/authz/permissions";
import { KlecxError } from "@/server/klecx/client";
import { errInfo, log } from "@/server/log";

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
  try {
    return { ok: true, value: await fn(actor) };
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
