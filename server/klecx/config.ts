import "server-only";
import {
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  type KeyObject,
} from "node:crypto";
import { getEnv } from "@/server/env";
import { klecxAudienceFor, type KlecxAudience } from "@/lib/klecx/audience";

/**
 * Which Klecx this backoffice talks to (Step 2.2), read from the environment:
 *
 * - **live**: `KLECX_API_URL`, `KLECX_AUDIENCE`, `BACKOFFICE_SIGNING_KEY`,
 *   `BACKOFFICE_KEY_ID` (all four; `server/env.ts` refuses a partial set);
 * - **fake**: `KLECX_FAKE=true` (local only) — the in-process fake of
 *   `server/klecx/fake.ts`. Without a configured key it signs with a throwaway
 *   key pair made when the process starts;
 * - **null**: not configured. The console still runs; Admin → Connection says so.
 */
export type KlecxConfig = {
  mode: "live" | "fake";
  /** Where requests go (`http://klecx.fake` for the fake). */
  baseUrl: string;
  audience: KlecxAudience;
  keyId: string;
  privateKey: KeyObject;
  /** The fake verifies tokens with it. */
  publicKey: KeyObject;
  /** Vercel's deployment-protection bypass for the Klecx deployment, if set. */
  protectionBypass?: string;
};

export const FAKE_KLECX_URL = "http://klecx.fake";

let cached: { marker: string; config: KlecxConfig | null } | undefined;
let throwawayKey: { privateKey: KeyObject; publicKey: KeyObject } | undefined;

export function getKlecxConfig(): KlecxConfig | null {
  const env = getEnv();
  const marker = JSON.stringify([
    env.KLECX_FAKE,
    env.KLECX_API_URL,
    env.KLECX_AUDIENCE,
    env.BACKOFFICE_KEY_ID,
    env.BACKOFFICE_SIGNING_KEY,
    env.KLECX_PROTECTION_BYPASS,
    env.APP_ENV,
  ]);
  if (cached?.marker === marker) return cached.config;

  let config: KlecxConfig | null = null;
  if (env.KLECX_FAKE) {
    let keys: { privateKey: KeyObject; publicKey: KeyObject; keyId: string };
    if (env.BACKOFFICE_SIGNING_KEY && env.BACKOFFICE_KEY_ID) {
      const privateKey = importPrivateKey(env.BACKOFFICE_SIGNING_KEY);
      keys = {
        privateKey,
        publicKey: createPublicKey(privateKey),
        keyId: env.BACKOFFICE_KEY_ID,
      };
    } else {
      throwawayKey ??= generateKeyPairSync("ed25519");
      keys = { ...throwawayKey, keyId: "fake-local" };
    }
    config = {
      mode: "fake",
      baseUrl: FAKE_KLECX_URL,
      audience: env.KLECX_AUDIENCE ?? klecxAudienceFor(env.APP_ENV),
      ...keys,
    };
  } else if (
    env.KLECX_API_URL &&
    env.KLECX_AUDIENCE &&
    env.BACKOFFICE_SIGNING_KEY &&
    env.BACKOFFICE_KEY_ID
  ) {
    const privateKey = importPrivateKey(env.BACKOFFICE_SIGNING_KEY);
    config = {
      mode: "live",
      baseUrl: env.KLECX_API_URL.replace(/\/+$/, ""),
      audience: env.KLECX_AUDIENCE,
      keyId: env.BACKOFFICE_KEY_ID,
      privateKey,
      publicKey: createPublicKey(privateKey),
      ...(env.KLECX_PROTECTION_BYPASS
        ? { protectionBypass: env.KLECX_PROTECTION_BYPASS }
        : {}),
    };
  }
  cached = { marker, config };
  return config;
}

function importPrivateKey(jwkJson: string): KeyObject {
  // `server/env.ts` has already checked the shape (signingKeyProblem).
  const { kty, crv, x, d } = JSON.parse(jwkJson) as Record<string, string>;
  return createPrivateKey({ key: { kty, crv, x, d }, format: "jwk" });
}
