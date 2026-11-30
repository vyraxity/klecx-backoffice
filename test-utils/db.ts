import { db } from "@/server/db/client";

/**
 * Empties the backoffice tables. Test files run one at a time (`maxWorkers: 1`
 * in jest.config.mjs). Refuses any database whose name doesn't say it's a
 * throwaway one, so a real DATABASE_URL in the shell can never be wiped.
 */
export async function resetDb() {
  const name = new URL(process.env.DATABASE_URL ?? "").pathname.slice(1);
  if (!/(^|_)(test|ci|e2e)(_|$)/.test(name)) {
    throw new Error(`Tests only run on a throwaway database (name with _test, _ci or _e2e), not "${name}".`);
  }
  await db.$executeRaw`TRUNCATE admin_invitations, two_factors, verifications, accounts, sessions, admins CASCADE`;
}
