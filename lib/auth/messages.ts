/** What each refusal says on screen. One place, so wording stays consistent. */
import { GENERIC_SIGN_IN_ERROR, PASSWORD_MIN_LENGTH } from "@/lib/auth/policy";

export const AUTH_MESSAGES: Record<string, string> = {
  invalid_credentials: GENERIC_SIGN_IN_ERROR,
  rate_limited: "Too many attempts. Wait a few minutes, then try again.",
  invalid_code: "That code didn't work. Check it and try again.",
  challenge_expired: "This sign-in took too long. Start again with your email and password.",
  invalid_password: "That password is wrong.",
  already_enabled: "Two-factor is already set up.",
  invalid_invitation: "This invitation link has expired or was already used. Ask for a new one.",
  invalid_password_link: "This password link has expired or was already used. Ask the Owner or an Admin for a new one.",
  name_required: "Enter your name.",
  password_too_short: `Use at least ${PASSWORD_MIN_LENGTH} characters.`,
  password_too_long: "Use at most 128 characters.",
  password_compromised: "This password appears in a known data breach. Choose a different one.",
  passwords_differ: "The two passwords don't match.",
  email_not_allowed: "This email address can't be used for a staff account.",
  unexpected: "Something went wrong. Try again.",
};

export function authMessage(code: string | undefined | null): string | null {
  if (!code) return null;
  return AUTH_MESSAGES[code] ?? AUTH_MESSAGES.unexpected!;
}
