import "server-only";
import { randomUUID } from "node:crypto";
import { authorize, Refused, type Actor } from "@/server/authz/permissions";
import { klecxFor } from "@/server/klecx/client";
import {
  klecxChangeEmailSchema,
  klecxRemoveSignInMethodSchema,
  klecxSendPasswordLinkSchema,
  SIGN_IN_METHODS,
  type KlecxChangeEmailResult,
  type KlecxRemoveSignInMethodResult,
  type KlecxSendPasswordLinkResult,
  type SignInMethod,
} from "@/lib/schemas/klecx/recovery";

/**
 * People → a person → Recovery (guide Step 4.3, Klecx `ADMIN_CONSOLE.md` §15):
 * change the email, remove a sign-in method, send a set-password link. Each
 * needs `users.security` **and a fresh step-up** (guide A3), a reason (signed
 * into the token, kept in both audit logs) and, for the email and sign-in
 * method changes, the identity-check note Klecx stores in the person's
 * history. Klecx re-checks the permission and its own rules (throwaway or
 * taken addresses, never the last sign-in method without a set-password link).
 * The backoffice keeps nothing about the person but the audit row (ids only).
 */

export const IDENTITY_CHECK_MIN = 10;
export const IDENTITY_CHECK_MAX = 500;
const REASON_MIN = 3;
const REASON_MAX = 500;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Common = { reason: string; idempotencyKey?: string };

function cleanReason(reason: string): string {
  const r = reason.trim();
  if (r.length < REASON_MIN || r.length > REASON_MAX)
    throw new Refused(
      "invalid",
      `Give a reason between ${REASON_MIN} and ${REASON_MAX} characters.`
    );
  return r;
}

function cleanIdentityCheck(note: string): string {
  const n = note.trim();
  if (n.length < IDENTITY_CHECK_MIN || n.length > IDENTITY_CHECK_MAX)
    throw new Refused(
      "invalid",
      `Describe how you verified the person (${IDENTITY_CHECK_MIN}–${IDENTITY_CHECK_MAX} characters).`
    );
  return n;
}

function userPath(userId: string, rest: string) {
  return `/api/v1/admin/users/${encodeURIComponent(userId)}/${rest}`;
}

async function guard(actor: Actor, action: string, userId: string) {
  await authorize(actor, "users.security", {
    action,
    stepUp: true,
    targetType: "user",
    targetId: userId,
  });
}

export async function changePersonEmail(
  actor: Actor,
  userId: string,
  input: Common & { newEmail: string; identityCheck: string }
): Promise<KlecxChangeEmailResult> {
  const action = "user.email_changed";
  await guard(actor, action, userId);
  const newEmail = input.newEmail.trim().toLowerCase();
  if (newEmail.length > 254 || !EMAIL_RE.test(newEmail))
    throw new Refused("invalid", "Enter a valid email address.");
  const identityCheck = cleanIdentityCheck(input.identityCheck);
  const reason = cleanReason(input.reason);
  const klecx = await klecxFor(actor);
  return klecx.post(
    userPath(userId, "change-email"),
    { newEmail, identityCheck },
    klecxChangeEmailSchema,
    {
      idempotencyKey: input.idempotencyKey?.trim() || randomUUID(),
      reason,
      audit: { action, targetType: "user", targetId: userId },
    }
  );
}

export async function sendPersonPasswordLink(
  actor: Actor,
  userId: string,
  input: Common
): Promise<KlecxSendPasswordLinkResult> {
  const action = "user.password_link_sent";
  await guard(actor, action, userId);
  const reason = cleanReason(input.reason);
  const klecx = await klecxFor(actor);
  return klecx.post(
    userPath(userId, "send-password-link"),
    {},
    klecxSendPasswordLinkSchema,
    {
      idempotencyKey: input.idempotencyKey?.trim() || randomUUID(),
      reason,
      audit: { action, targetType: "user", targetId: userId },
    }
  );
}

export async function removePersonSignInMethod(
  actor: Actor,
  userId: string,
  input: Common & {
    provider: string;
    identityCheck: string;
    sendPasswordLink?: boolean;
  }
): Promise<KlecxRemoveSignInMethodResult> {
  const action = "user.sign_in_method_removed";
  await guard(actor, action, userId);
  if (!(SIGN_IN_METHODS as readonly string[]).includes(input.provider))
    throw new Refused("invalid", "Unknown sign-in method.");
  const provider = input.provider as SignInMethod;
  const identityCheck = cleanIdentityCheck(input.identityCheck);
  const reason = cleanReason(input.reason);
  const klecx = await klecxFor(actor);
  const res = await klecx.request(
    "DELETE",
    userPath(userId, `sign-in-methods/${encodeURIComponent(provider)}`),
    klecxRemoveSignInMethodSchema,
    {
      body: {
        identityCheck,
        ...(input.sendPasswordLink ? { sendPasswordLink: true } : {}),
      },
      write: {
        idempotencyKey: input.idempotencyKey?.trim() || randomUUID(),
        reason,
        audit: { action, targetType: "user", targetId: userId },
      },
    }
  );
  return res.data;
}
