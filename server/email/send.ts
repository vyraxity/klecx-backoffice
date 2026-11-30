import "server-only";
import { Resend } from "resend";
import { getEnv } from "@/server/env";
import { errInfo, log } from "@/server/log";

/**
 * Emails to staff (sign-in alerts; invitations from Step 1.3).
 *
 * - With `RESEND_API_KEY` (required on preview and production): sent by Resend.
 * - Locally without a key: printed to the terminal, so links can be clicked.
 * - Under Jest: kept in `testOutbox` (never sent, never printed).
 *
 * Never throws: a failed email must not break a sign-in. Failures are logged
 * without the address or the content.
 */
export type OutgoingEmail = { to: string; subject: string; text: string };

export const testOutbox: OutgoingEmail[] = [];

let client: Resend | undefined;

export async function sendEmail(email: OutgoingEmail): Promise<boolean> {
  if (process.env.NODE_ENV === "test") {
    testOutbox.push(email);
    return true;
  }
  const env = getEnv();
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) {
    process.stdout.write(
      `\n--- email (not sent: no RESEND_API_KEY) ---\nTo: ${email.to}\nSubject: ${email.subject}\n\n${email.text}\n---\n`
    );
    return true;
  }
  try {
    client ??= new Resend(env.RESEND_API_KEY);
    const { error } = await client.emails.send({
      from: env.EMAIL_FROM,
      to: email.to,
      subject: email.subject,
      text: email.text,
    });
    if (error) {
      log.error({ err: { name: error.name, message: error.message } }, "email_failed");
      return false;
    }
    return true;
  } catch (err) {
    log.error({ err: errInfo(err) }, "email_failed");
    return false;
  }
}
