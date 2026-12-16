import { z } from "zod";

/**
 * Step 4.3 — account access recovery. Mirrors Klecx's allow-list DTOs in
 * `lib/schemas/admin/responses.ts` (`adminChangeEmailDto`,
 * `adminSendPasswordLinkDto`, `adminRemoveSignInMethodDto`): no email
 * addresses, no tokens.
 */
export const SIGN_IN_METHODS = ["credential", "google", "github"] as const;
export type SignInMethod = (typeof SIGN_IN_METHODS)[number];

export const klecxChangeEmailSchema = z.object({
  ok: z.literal(true),
  revokedSessions: z.number().int().nonnegative(),
});

export const klecxSendPasswordLinkSchema = z.object({
  ok: z.literal(true),
  hadPassword: z.boolean(),
  expiresAt: z.string(),
});

export const klecxRemoveSignInMethodSchema = z.object({
  ok: z.literal(true),
  provider: z.enum(SIGN_IN_METHODS),
  passwordLinkSent: z.boolean(),
  revokedSessions: z.number().int().nonnegative(),
});

export type KlecxChangeEmailResult = z.infer<typeof klecxChangeEmailSchema>;
export type KlecxSendPasswordLinkResult = z.infer<typeof klecxSendPasswordLinkSchema>;
export type KlecxRemoveSignInMethodResult = z.infer<typeof klecxRemoveSignInMethodSchema>;

/** How a sign-in method is named in the console. */
export function signInMethodLabel(method: string): string {
  if (method === "credential") return "Password";
  if (method === "google") return "Google";
  if (method === "github") return "GitHub";
  return method;
}
