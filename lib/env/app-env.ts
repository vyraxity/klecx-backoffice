/**
 * Which backoffice environment this deployment is (guide A6). Each one manages
 * its matching Klecx environment only: local ↔ localhost:3000, preview ↔
 * dev.klecx.com, production ↔ klecx.com.
 *
 * Isomorphic (no secrets): the badge and tests use it.
 */
export const APP_ENVS = ["local", "preview", "production"] as const;
export type AppEnv = (typeof APP_ENVS)[number];

export const APP_ENV_LABEL: Record<AppEnv, string> = {
  local: "LOCAL",
  preview: "PREVIEW",
  production: "PRODUCTION",
};
