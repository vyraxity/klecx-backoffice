import "server-only";
import { db } from "@/server/db/client";
import { getEnv } from "@/server/env";
import { sendEmail } from "@/server/email/send";
import { log } from "@/server/log";

/**
 * Every completed sign-in (after the two-factor code) records the time and
 * emails the admin (guide A3), so a sign-in they didn't make is noticed.
 */
export async function onAdminSignedIn(session: {
  userId: string;
  ipAddress?: string | null;
  userAgent?: string | null;
}) {
  const admin = await db.admin.update({
    where: { id: session.userId },
    data: { lastSignInAt: new Date() },
    select: { email: true, name: true },
  });
  log.info({ adminId: session.userId }, "admin_signed_in");
  const env = getEnv();
  await sendEmail({
    to: admin.email,
    subject: "New sign-in to Klecx Backoffice",
    text: [
      `Hello ${admin.name || "there"},`,
      "",
      `Someone signed in to Klecx Backoffice (${env.APP_ENV}) with your account.`,
      "",
      `Time: ${new Date().toUTCString()}`,
      `Browser: ${(session.userAgent ?? "unknown").slice(0, 200)}`,
      `IP address: ${session.ipAddress || "unknown"}`,
      "",
      "If this wasn't you, tell the owner of the backoffice at once: they can end your sessions and disable the account.",
      "",
      env.APP_URL,
    ].join("\n"),
  });
}
