import "server-only";
import { timingSafeEqual } from "node:crypto";
import { getEnv } from "@/server/env";

/**
 * Scheduled jobs (Step 3.4): Vercel Cron calls the paths in `vercel.json` with
 * `Authorization: Bearer <CRON_SECRET>`. These routes have no admin session,
 * so this secret is their only check; without `CRON_SECRET` every call is
 * refused. Listed in `CRON_ROUTES` (`lib/permissions/routes.ts`).
 */
export function isCronAuthorized(h: Headers): boolean {
  const secret = getEnv().CRON_SECRET;
  if (!secret) return false;
  const given = h.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
