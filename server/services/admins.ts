import "server-only";
import { db } from "@/server/db/client";
import { endAllSessions } from "@/server/auth/session";
import { log } from "@/server/log";

/**
 * Disables an admin (guide A3): sign-in refused and every session ended at
 * once. Never deletes (the audit log keeps their name). The Admins screen,
 * the Owner guards, step-up and the audit entry come with Step 1.3.
 */
export async function disableAdmin(adminId: string, disabledById: string | null): Promise<void> {
  await db.admin.update({
    where: { id: adminId },
    data: { status: "DISABLED", disabledAt: new Date(), disabledById },
  });
  const ended = await endAllSessions(adminId);
  log.info({ adminId, disabledById, sessionsEnded: ended }, "admin_disabled");
}
