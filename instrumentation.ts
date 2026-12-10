/**
 * Runs once when a server instance starts. Validating the environment here
 * means a deployment with a missing or wrong variable fails at once, with a
 * message naming the variable, instead of on the first request that needs it.
 *
 * It also brings the built-in roles' rows in step with
 * `lib/permissions/catalog.ts` (names, descriptions, limits). Their
 * permissions are read from the catalog anyway, so a failure here is logged,
 * not fatal.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { getEnv } = await import("@/server/env");
    getEnv();
    const { syncBuiltInRoles } = await import("@/server/services/roles");
    const { errInfo, log } = await import("@/server/log");
    await syncBuiltInRoles().catch((err) => log.error({ err: errInfo(err) }, "built_in_roles_sync_failed"));
  }
}
