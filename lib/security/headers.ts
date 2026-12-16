/**
 * Security headers for every response of the backoffice (guide Step 1.1).
 * `proxy.ts` sets them, with the per-request Content-Security-Policy.
 *
 * An internal tool: never indexed, never framed, never sends a Referer to
 * another site. `same-origin`, not `no-referrer` (the guide's value): with
 * `no-referrer`, browsers send `Origin: null` on same-site POSTs, and Next.js
 * then refuses every server action (its cross-site request check).
 */

/** Headers that don't change per request. */
export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "Strict-Transport-Security": "max-age=63072000; includeSubDomains; preload",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "same-origin",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
};

/** A fresh, unguessable nonce (128 bits, base64). Works in the Edge and Node runtimes. */
export function createNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

/**
 * The Content-Security-Policy for one response. Scripts run only with the
 * request's nonce (Next.js puts it on its own scripts); `'strict-dynamic'` lets
 * them load the app's chunks. No `unsafe-inline` or `unsafe-eval` scripts,
 * except `unsafe-eval` in development (React's debugging needs it).
 *
 * Add a host here only when the browser really loads something from it.
 */
export function buildCsp(nonce: string, opts: { dev?: boolean } = {}): string {
  const directives: [string, string[]][] = [
    ["default-src", ["'self'"]],
    ["script-src", ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", ...(opts.dev ? ["'unsafe-eval'"] : [])]],
    // Tailwind and Radix set inline styles; styles can't run code.
    ["style-src", ["'self'", "'unsafe-inline'"]],
    // Step 4.5: support-ticket screenshots are Klecx's signed private links on
    // Cloudinary's API host (valid 10 minutes), shown on the ticket page.
    ["img-src", ["'self'", "data:", "blob:", "https://api.cloudinary.com"]],
    ["font-src", ["'self'", "data:"]],
    // Hot reload in development.
    ["connect-src", ["'self'", ...(opts.dev ? ["ws:", "wss:"] : [])]],
    ["frame-src", ["'none'"]],
    ["frame-ancestors", ["'none'"]],
    ["object-src", ["'none'"]],
    ["base-uri", ["'none'"]],
    ["form-action", ["'self'"]],
    ...(opts.dev ? [] : ([["upgrade-insecure-requests", []]] as [string, string[]][])),
  ];
  return directives
    .map(([name, values]) => (values.length ? `${name} ${values.join(" ")}` : name))
    .join("; ");
}
