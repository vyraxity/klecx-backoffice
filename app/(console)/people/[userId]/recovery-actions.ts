"use server";

import { runAdminAction } from "@/server/authz/actions";
import {
  changePersonEmail,
  removePersonSignInMethod,
  sendPersonPasswordLink,
} from "@/server/services/recovery";

/**
 * Step 4.3 — the Recovery panel's actions (`users.security` + step-up, checked
 * in the service). Kept apart from `actions.ts` so Steps 4.2–4.5 don't edit
 * the same file.
 */

export async function changeEmailAction(
  userId: string,
  input: { newEmail: string; identityCheck: string; reason: string; idempotencyKey: string }
) {
  return runAdminAction((actor) => changePersonEmail(actor, userId, input));
}

export async function sendPasswordLinkAction(
  userId: string,
  input: { reason: string; idempotencyKey: string }
) {
  return runAdminAction((actor) => sendPersonPasswordLink(actor, userId, input));
}

export async function removeSignInMethodAction(
  userId: string,
  input: {
    provider: string;
    identityCheck: string;
    sendPasswordLink: boolean;
    reason: string;
    idempotencyKey: string;
  }
) {
  return runAdminAction((actor) => removePersonSignInMethod(actor, userId, input));
}
