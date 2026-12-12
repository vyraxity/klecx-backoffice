import "server-only";
import { db } from "@/server/db/client";
import { audit } from "@/server/audit";
import { errInfo, log } from "@/server/log";
import { KlecxError, klecxForSystem } from "@/server/klecx/client";
import { klecxPurgedUsersSchema } from "@/lib/schemas/klecx/deletions";
import { deleteNotesOfErasedAccounts } from "@/server/services/user-notes";

/**
 * The daily erased-notes clean-up (guide Step 4.4). Asks Klecx which accounts
 * were erased since the last successful run (`GET /users/purged?since=`,
 * `users.read`, through the read-only system client) and deletes this app's
 * `user_notes` about them: once Klecx has erased a person, nothing about them
 * stays here either. Audited as the system (`adminId` null): one
 * `user_note.erased` row per person whose notes went, and one
 * `user_notes.erased_cleanup` row per run, whose `until` is where the next run
 * starts (minus a day of overlap, so a late erase isn't missed). Idempotent.
 * Run by Vercel Cron (`vercel.json` → `/api/cron/erased-notes`), like the
 * Cloudinary job (Step 3.4).
 */

export const ERASED_NOTES_ACTION = "user_notes.erased_cleanup";
const OVERLAP_MS = 24 * 60 * 60 * 1000;
const MAX_PAGES = 100;
const DELETE_CHUNK = 500;

export type ErasedNotesResult =
  | { status: "skipped"; reason: "klecx_not_configured" }
  | { status: "failed"; reason: string }
  | { status: "ok"; accounts: number; notesDeleted: number };

/** Where this run starts: the last successful run's `until` minus the overlap, or the beginning. */
async function sinceForNextRun(): Promise<Date> {
  const last = await db.adminAuditLog.findFirst({
    where: { action: ERASED_NOTES_ACTION, result: "ok" },
    orderBy: { createdAt: "desc" },
    select: { metadata: true },
  });
  const until = (last?.metadata as { until?: unknown } | null)?.until;
  const t = typeof until === "string" ? Date.parse(until) : NaN;
  return Number.isNaN(t) ? new Date(0) : new Date(t - OVERLAP_MS);
}

export async function runErasedNotesJob(
  opts: { now?: Date; requestId?: string | null } = {}
): Promise<ErasedNotesResult> {
  const now = opts.now ?? new Date();
  const requestId = opts.requestId ?? `job_erased_notes_${now.getTime()}`;
  const klecx = klecxForSystem(["users.read"], requestId);
  if (!klecx.config) return { status: "skipped", reason: "klecx_not_configured" };

  const since = await sinceForNextRun();
  const ids = new Set<string>();
  try {
    let cursor: string | null = null;
    let pages = 0;
    do {
      const qs = new URLSearchParams({ since: since.toISOString() });
      if (cursor) qs.set("cursor", cursor);
      const page = await klecx.get(`/api/v1/admin/users/purged?${qs}`, klecxPurgedUsersSchema);
      for (const item of page.items) ids.add(item.id);
      cursor = page.nextCursor;
      pages++;
    } while (cursor && pages < MAX_PAGES);
    if (cursor) throw new KlecxError(null, "klecx_bad_response", "Too many pages of erased accounts", requestId);
  } catch (err) {
    const reason = err instanceof KlecxError ? err.code : "internal_error";
    log.warn({ err: errInfo(err), reason }, "erased_notes_failed");
    await audit({ adminId: null, action: ERASED_NOTES_ACTION, result: "error", metadata: { reason }, requestId });
    return { status: "failed", reason };
  }

  let notesDeleted = 0;
  const all = [...ids];
  for (let i = 0; i < all.length; i += DELETE_CHUNK) {
    notesDeleted += await deleteNotesOfErasedAccounts(all.slice(i, i + DELETE_CHUNK), { adminId: null, requestId });
  }

  await audit({
    adminId: null,
    action: ERASED_NOTES_ACTION,
    result: "ok",
    metadata: { since: since.toISOString(), until: now.toISOString(), accounts: ids.size, notesDeleted },
    requestId,
  });
  return { status: "ok", accounts: ids.size, notesDeleted };
}
