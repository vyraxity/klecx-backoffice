import { db } from "@/server/db/client";
import { syncBuiltInRoles } from "@/server/services/roles";

/**
 * Empties the backoffice tables. Test files run one at a time (`maxWorkers: 1`
 * in jest.config.mjs). Refuses any database whose name doesn't say it's a
 * throwaway one, so a real DATABASE_URL in the shell can never be wiped.
 */
export async function resetDb() {
  const name = new URL(process.env.DATABASE_URL ?? "").pathname.slice(1);
  if (!/(^|_)(test|ci|e2e)(_|$)/.test(name)) {
    throw new Error(
      `Tests only run on a throwaway database (name with _test, _ci or _e2e), not "${name}".`
    );
  }
  // TRUNCATE skips the audit log's append-only trigger (it guards row updates and deletes).
  await db.$executeRaw`TRUNCATE admin_audit_log, cost_entries, cost_settings, vendor_budgets, cloudinary_usage_daily, approval_requests, user_notes, ownership_transfers, admin_roles, admin_invitations, two_factors, verifications, accounts, sessions, admins CASCADE`;
  await db.$executeRaw`DELETE FROM roles WHERE built_in = false`;
  await syncBuiltInRoles();
}
