import { NextRequest, NextResponse } from "next/server";
import { buildCsp, createNonce, SECURITY_HEADERS } from "@/lib/security/headers";

/**
 * Every response gets the security headers (`lib/security/headers.ts`); pages
 * get a Content-Security-Policy with a fresh nonce. The request carries the
 * nonce too (`x-nonce` and the CSP header), so Next.js puts it on its scripts.
 * Pages must render dynamically for that (the root layout reads `headers()`).
 *
 * Sign-in checks come with Step 1.2 (`requireAdmin()` in every page and route).
 */
export function proxy(req: NextRequest) {
  const isApi = req.nextUrl.pathname.startsWith("/api/");
  const nonce = createNonce();
  const csp = buildCsp(nonce, { dev: process.env.NODE_ENV === "development" });

  const requestHeaders = new Headers(req.headers);
  // Step 7.1: the request id is ours, never the browser's. It goes into the
  // audit log, the logs and Klecx's audit rows, so a client mustn't choose it
  // (or reuse an earlier one).
  const requestId = crypto.randomUUID();
  requestHeaders.set("x-request-id", requestId);
  if (!isApi) {
    requestHeaders.set("x-nonce", nonce);
    requestHeaders.set("Content-Security-Policy", csp);
  }

  const res = NextResponse.next({ request: { headers: requestHeaders } });
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.headers.set(name, value);
  res.headers.set("x-request-id", requestId);
  // API answers are JSON, never HTML: the strictest policy, and never cached.
  res.headers.set("Content-Security-Policy", isApi ? "default-src 'none'; frame-ancestors 'none'" : csp);
  if (isApi) res.headers.set("Cache-Control", "no-store");
  return res;
}

export default proxy;

export const config = {
  // Everything, including robots.txt and static files, so the noindex and
  // framing headers are on every response.
  matcher: ["/:path*"],
};
