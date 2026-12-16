import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { db } from "@/server/db/client";
import { getEnv } from "@/server/env";
import { REMEMBER_DEVICE_SECONDS } from "@/lib/auth/policy";

/**
 * "Remember this device for 7 days" at the two-factor step (owner, 2026-12-16).
 *
 * Two pieces, both needed for a sign-in without the code:
 * 1. **Better Auth's trusted device** (`trustDevice: true` on the code check): a signed
 *    cookie bound to the admin, backed by a `verifications` row (`trust-device-…`) that
 *    the server can delete. The plugin then skips the code at the next password sign-in.
 *    It **renews** that row for its full lifetime at every such sign-in.
 * 2. **Our fixed window** (this file): a cookie signed with `BETTER_AUTH_SECRET` holding
 *    the admin's id and the moment the 7 days end, set once when the code is entered and
 *    never extended. `signInWithPassword()` hides Better Auth's trust cookie from the
 *    sign-in unless this cookie is valid for the admin signing in, so the code is asked
 *    again 7 days after it was last typed, however often the device is used.
 *
 * The password is always required; step-up (a fresh code for high-impact actions)
 * is unchanged. Ending an admin's sessions (sign out everywhere, an Owner ending them,
 * disabling the account) forgets their remembered devices (`forgetRememberedDevices`).
 */

const COOKIE_BASE = "klecx-backoffice.remembered_device";
/** Better Auth's trusted-device cookie (`<prefix>.trust_device`, `__Secure-` when secure). */
const TRUST_DEVICE_COOKIE_SUFFIX = "klecx-backoffice.trust_device";
/** The identifier prefix of Better Auth's trusted-device rows in `verifications`. */
const TRUST_DEVICE_IDENTIFIER_PREFIX = "trust-device-";

function secureCookies(): boolean {
  return getEnv().APP_ENV !== "local";
}

export function rememberedDeviceCookieName(): string {
  return secureCookies() ? `__Secure-${COOKIE_BASE}` : COOKIE_BASE;
}

function sign(adminId: string, untilMs: number): string {
  return createHmac("sha256", getEnv().BETTER_AUTH_SECRET)
    .update(`remembered-device:${adminId}:${untilMs}`)
    .digest("base64url");
}

export type RememberedDeviceCookie = {
  name: string;
  value: string;
  options: { httpOnly: true; secure: boolean; sameSite: "lax"; path: "/"; maxAge: number };
};

/** The cookie to set once the code was entered with "Remember this device" ticked. */
export function rememberedDeviceCookie(adminId: string, now = Date.now()): RememberedDeviceCookie {
  const untilMs = now + REMEMBER_DEVICE_SECONDS * 1000;
  return {
    name: rememberedDeviceCookieName(),
    value: `${adminId}.${untilMs}.${sign(adminId, untilMs)}`,
    options: {
      httpOnly: true,
      secure: secureCookies(),
      sameSite: "lax",
      path: "/",
      maxAge: REMEMBER_DEVICE_SECONDS,
    },
  };
}

/** `Set-Cookie` form, for callers outside Next.js (tests). */
export function serializeCookie(c: RememberedDeviceCookie): string {
  return [
    `${c.name}=${c.value}`,
    `Max-Age=${c.options.maxAge}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    ...(c.options.secure ? ["Secure"] : []),
  ].join("; ");
}

function readCookies(headers: Headers): Array<[string, string]> {
  const raw = headers.get("cookie");
  if (!raw) return [];
  return raw
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const eq = part.indexOf("=");
      return eq < 0 ? [part, ""] : [part.slice(0, eq), part.slice(eq + 1)];
    });
}

/** When this device's remembered window ends for this admin, or null (none, forged, expired, someone else's). */
export function rememberedUntil(headers: Headers, adminId: string, now = Date.now()): Date | null {
  const value = readCookies(headers).find(([name]) => name === rememberedDeviceCookieName())?.[1];
  if (!value) return null;
  const [id, untilRaw, mac] = value.split(".");
  if (!id || !untilRaw || !mac || id !== adminId || !/^\d{1,16}$/.test(untilRaw)) return null;
  const untilMs = Number(untilRaw);
  const expected = Buffer.from(sign(id, untilMs));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  // A window can't be longer than the policy, whatever the cookie says.
  if (untilMs <= now || untilMs > now + REMEMBER_DEVICE_SECONDS * 1000) return null;
  return new Date(untilMs);
}

/** The request's headers without Better Auth's trusted-device cookie (the code will be asked). */
export function withoutTrustDeviceCookie(headers: Headers): Headers {
  const out = new Headers(headers);
  const kept = readCookies(headers).filter(([name]) => !name.endsWith(TRUST_DEVICE_COOKIE_SUFFIX));
  if (kept.length) out.set("cookie", kept.map(([k, v]) => `${k}=${v}`).join("; "));
  else out.delete("cookie");
  return out;
}

type VerificationClient = Pick<typeof db, "verification">;

/** Deletes every remembered device of an admin (Better Auth's rows): the next sign-in asks for the code. */
export async function forgetRememberedDevices(
  adminId: string,
  client: VerificationClient = db
): Promise<number> {
  const { count } = await client.verification.deleteMany({
    where: { value: adminId, identifier: { startsWith: TRUST_DEVICE_IDENTIFIER_PREFIX } },
  });
  return count;
}
