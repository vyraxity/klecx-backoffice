/**
 * Domain validation and address-testing helpers for People → Blocked domains
 * (guide Step 4.7, `ADMIN_CONSOLE.md` §10). Matches Klecx's rules in
 * `server/auth/disposable-email.ts` (case-insensitive, subdomains match too).
 */

export const BLOCKED_DOMAIN_REASON_MIN = 3;
export const BLOCKED_DOMAIN_REASON_MAX = 500;

const DOMAIN_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/**
 * Normalize and validate a domain name (e.g. `"Example.COM "` → `"example.com"`).
 * Returns `null` for full email addresses, URLs, single-label hosts, or invalid labels.
 */
export function normalizeBlockedDomain(raw: string): string | null {
  const domain = raw.trim().toLowerCase();
  if (domain.length < 3 || domain.length > 253) return null;
  if (domain.includes("@") || domain.includes("/") || domain.includes(":")) {
    return null;
  }
  const labels = domain.split(".");
  if (labels.length < 2) return null;
  for (const label of labels) {
    if (!DOMAIN_LABEL_RE.test(label)) return null;
  }
  const tld = labels[labels.length - 1]!;
  if (tld.length < 2 || /^\d+$/.test(tld)) return null;
  return domain;
}

function matchDomainInSet(
  domain: string,
  set: ReadonlySet<string>
): string | null {
  const parts = domain.split(".");
  for (let i = 0; i < parts.length - 1; i++) {
    const candidate = parts.slice(i).join(".");
    if (set.has(candidate)) return candidate;
  }
  return null;
}

export type AddressBlockTestResult =
  | { kind: "empty" }
  | { kind: "invalid" }
  | {
      kind: "blocked";
      domain: string;
      source: "builtin" | "admin";
      matchedDomain: string;
    }
  | { kind: "allowed"; domain: string };

/**
 * Check whether an email address (or bare domain) would be blocked by either
 * Klecx's built-in list or the admin-managed table. Subdomains match too.
 */
export function testEmailAgainstBlockedDomains(
  input: string,
  adminDomains: readonly string[],
  builtInDomains: readonly string[]
): AddressBlockTestResult {
  const trimmed = input.trim().toLowerCase();
  if (!trimmed) return { kind: "empty" };

  let rawDomain: string;
  if (trimmed.includes("@")) {
    const at = trimmed.lastIndexOf("@");
    const local = trimmed.slice(0, at);
    rawDomain = trimmed.slice(at + 1);
    if (!local || local.includes(" ") || trimmed.indexOf("@") !== at) {
      return { kind: "invalid" };
    }
  } else {
    rawDomain = trimmed;
  }

  const domain = normalizeBlockedDomain(rawDomain);
  if (!domain) return { kind: "invalid" };

  const builtInSet = new Set(builtInDomains.map((d) => d.toLowerCase()));
  const builtInMatch = matchDomainInSet(domain, builtInSet);
  if (builtInMatch) {
    return {
      kind: "blocked",
      domain,
      source: "builtin",
      matchedDomain: builtInMatch,
    };
  }

  const adminSet = new Set(adminDomains.map((d) => d.toLowerCase()));
  const adminMatch = matchDomainInSet(domain, adminSet);
  if (adminMatch) {
    return {
      kind: "blocked",
      domain,
      source: "admin",
      matchedDomain: adminMatch,
    };
  }

  return { kind: "allowed", domain };
}
