import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { SignJWT } from "jose";
import type { KlecxConfig } from "@/server/klecx/config";

/**
 * The per-request admin token (guide A2; the contract is Klecx's
 * `server/http/admin-token.ts` and `docs/admin-api.md`). Signed with
 * `BACKOFFICE_SIGNING_KEY` (Ed25519, header `kid` = `BACKOFFICE_KEY_ID`) and
 * valid 60 seconds. It names the admin, their **current** permissions, this
 * exact request (method, path + query, body hash) and a random `jti` Klecx
 * refuses to see twice, so it can't be reused for anything else.
 */

export const TOKEN_ISSUER = "klecx-backoffice";
export const TOKEN_LIFETIME_S = 60;
export const TOKEN_SCHEME = "Backoffice";
export const REASON_MAX = 500;

/** The staff member a call is made for. */
export type KlecxCaller = {
  adminId: string;
  email: string;
  permissions: Iterable<string>;
  /** The backoffice request id: both apps log it (`rid`). */
  requestId: string;
};

/** base64url(SHA-256(body)), as Klecx computes it. */
export function bodyHash(body: string): string {
  return createHash("sha256").update(body, "utf8").digest("base64url");
}

export async function signKlecxToken(
  config: Pick<KlecxConfig, "audience" | "keyId" | "privateKey">,
  input: {
    caller: KlecxCaller;
    method: string;
    /** Path + query exactly as requested (`htu`). */
    pathWithQuery: string;
    /** The exact body sent; "" for none. */
    body: string;
    reason?: string;
    /**
     * Step 4.1: an approved IP reveal (guide A3). Klecx's sign-in-ips route
     * needs `ipSubject` = the person and `approvalId`. Only the client adds it,
     * after checking the approval in the database.
     */
    ipReveal?: { subject: string; approvalId: string };
    /**
     * Step 5.2: the credit-adjustment limits of the admin's roles and, for an
     * approved four-eyes adjustment, its id and exact delta (Klecx's claim
     * `credits` + `approvalId`). Only the client adds it, for the adjust route.
     */
    credits?: {
      limit: number | null;
      dailyLimit: number | null;
      approval?: { id: string; delta: number };
    };
    now?: Date;
  }
): Promise<string> {
  const iat = Math.floor((input.now ?? new Date()).getTime() / 1000);
  const method = input.method.toUpperCase();
  const isRead = method === "GET" || method === "HEAD";
  const reason = input.reason?.trim().slice(0, REASON_MAX);
  return new SignJWT({
    email: input.caller.email,
    perms: [...new Set(input.caller.permissions)].sort(),
    htm: method,
    htu: input.pathWithQuery,
    // Required for every write, even an empty one (the hash of "").
    ...(isRead && !input.body ? {} : { bh: bodyHash(input.body) }),
    rid: input.caller.requestId.slice(0, 128),
    ...(reason ? { reason } : {}),
    ...(input.ipReveal
      ? {
          ipSubject: input.ipReveal.subject,
          approvalId: input.ipReveal.approvalId,
        }
      : {}),
    ...(input.credits
      ? {
          credits: {
            limit: input.credits.limit,
            dailyLimit: input.credits.dailyLimit,
            ...(input.credits.approval ? { approvedDelta: input.credits.approval.delta } : {}),
          },
          ...(input.credits.approval ? { approvalId: input.credits.approval.id } : {}),
        }
      : {}),
  })
    .setProtectedHeader({ alg: "EdDSA", kid: config.keyId, typ: "JWT" })
    .setIssuer(TOKEN_ISSUER)
    .setAudience(config.audience)
    .setSubject(input.caller.adminId)
    .setJti(randomUUID())
    .setIssuedAt(iat)
    .setExpirationTime(iat + TOKEN_LIFETIME_S)
    .sign(config.privateKey);
}
