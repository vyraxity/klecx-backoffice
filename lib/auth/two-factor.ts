/** The secret from an otpauth:// URI, in groups of four for typing by hand. */
export function manualEntryKey(totpUri: string): string {
  try {
    const secret = new URL(totpUri).searchParams.get("secret") ?? "";
    return secret.replace(/(.{4})/g, "$1 ").trim();
  } catch {
    return "";
  }
}

/** A 6-digit authenticator code (spaces allowed while typing). */
export function normalizeTotpCode(code: string): string {
  return code.replace(/\s+/g, "");
}

export const TOTP_CODE_PATTERN = /^\d{6}$/;
