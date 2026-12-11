import type { AppEnv } from "@/lib/env/app-env";

/**
 * The Klecx environments a token can be for (`aud`, guide A2). Each backoffice
 * environment manages only its matching Klecx: local ↔ klecx-local (localhost:3000),
 * preview ↔ klecx-preview (dev.klecx.com), production ↔ klecx-production (klecx.com).
 */
export const KLECX_AUDIENCES = [
  "klecx-local",
  "klecx-preview",
  "klecx-production",
] as const;
export type KlecxAudience = (typeof KLECX_AUDIENCES)[number];

export function klecxAudienceFor(appEnv: AppEnv): KlecxAudience {
  return `klecx-${appEnv}`;
}
