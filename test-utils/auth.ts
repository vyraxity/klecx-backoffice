import { base32 } from "@better-auth/utils/base32";
import { createOTP } from "@better-auth/utils/otp";

/** The current 6-digit code for an otpauth:// URI (what the authenticator app shows). */
export async function totpFromUri(totpUri: string, offsetSeconds = 0): Promise<string> {
  const secretB32 = new URL(totpUri).searchParams.get("secret") ?? "";
  const secret = new TextDecoder().decode(base32.decode(secretB32));
  if (offsetSeconds === 0) return createOTP(secret).totp();
  const realNow = Date.now;
  Date.now = () => realNow() + offsetSeconds * 1000;
  try {
    return await createOTP(secret).totp();
  } finally {
    Date.now = realNow;
  }
}

/** Merges `Set-Cookie` values into a request's `Cookie` header, like a browser. */
export class CookieJar {
  private cookies = new Map<string, string>();

  absorb(setCookie: string | null) {
    if (!setCookie) return;
    // Split on commas that start a new cookie (not the ones inside Expires=).
    for (const part of setCookie.split(/,(?=\s*[^;=\s]+=)/)) {
      const [pair, ...attrs] = part.trim().split(";");
      const eq = pair!.indexOf("=");
      const name = pair!.slice(0, eq).trim();
      const value = pair!.slice(eq + 1).trim();
      const maxAge = attrs.find((a) => a.trim().toLowerCase().startsWith("max-age="));
      if (!value || (maxAge && Number(maxAge.split("=")[1]) <= 0)) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }

  headers(extra: Record<string, string> = {}): Headers {
    const h = new Headers(extra);
    const cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
    if (cookie) h.set("cookie", cookie);
    return h;
  }

  names() {
    return [...this.cookies.keys()];
  }
}
