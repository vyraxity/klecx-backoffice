/**
 * Runs once when a server instance starts. Validating the environment here
 * means a deployment with a missing or wrong variable fails at once, with a
 * message naming the variable, instead of on the first request that needs it.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { getEnv } = await import("@/server/env");
    getEnv();
  }
}
