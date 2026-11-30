/**
 * `ALLOWED_ADMIN_EMAIL_DOMAINS` (guide Step 1.2): when the list is empty any
 * address may be invited; otherwise only addresses on one of those domains
 * (exact match, not subdomains) may be invited or sign in.
 *
 * `scripts/bootstrap-owner.mjs` repeats this rule (it runs without the app's TypeScript).
 */
export function isAllowedAdminEmail(email: string, allowedDomains: readonly string[]): boolean {
  if (allowedDomains.length === 0) return true;
  const at = email.lastIndexOf("@");
  if (at < 1) return false;
  const domain = email.slice(at + 1).trim().toLowerCase();
  return allowedDomains.includes(domain);
}

/** Emails are stored and compared in lower case, without surrounding spaces. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}
