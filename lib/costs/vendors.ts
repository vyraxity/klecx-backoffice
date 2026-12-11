/**
 * The vendor list (guide Step 3.4), seeded by migration `20261211b_pnl_invoices`
 * (ids = keys) and the default cost settings (guide A5 §4, Part D answer 4).
 */

export const VENDOR_KEYS = [
  "ai_provider",
  "cloudinary",
  "resend",
  "vercel",
  "database",
  "upstash",
  "sentry",
  "domains",
  "creem_fees",
  "other",
] as const;
export type VendorKey = (typeof VENDOR_KEYS)[number];

export function isVendorKey(v: unknown): v is VendorKey {
  return (
    typeof v === "string" && (VENDOR_KEYS as readonly string[]).includes(v)
  );
}

/** Display names (the same as the seeded `vendors.name`). */
export const VENDOR_NAMES: Record<VendorKey, string> = {
  ai_provider: "AI provider",
  cloudinary: "Cloudinary (storage)",
  resend: "Resend (email)",
  vercel: "Vercel (hosting)",
  database: "Database",
  upstash: "Upstash (Redis)",
  sentry: "Sentry (monitoring)",
  domains: "Domains",
  creem_fees: "Creem (payment fees)",
  other: "Other",
};

/** How each vendor's cost is estimated before its invoice arrives (guide A5 §6). */
export const VENDOR_ESTIMATE_HINT: Record<VendorKey, string> = {
  ai_provider:
    "Estimated per call by Klecx (provider price book), less the search free tier.",
  cloudinary:
    "Cloudinary's usage API, read daily; otherwise Klecx's stored bytes × the storage rate.",
  resend: "Mostly a fixed monthly plan: enter it as a recurring cost.",
  vercel: "A fixed monthly amount: enter it as a recurring cost.",
  database: "A fixed monthly amount: enter it as a recurring cost.",
  upstash: "A fixed monthly amount: enter it as a recurring cost.",
  sentry: "A fixed monthly amount: enter it as a recurring cost.",
  domains: "Enter yearly renewals as an invoice in the month paid.",
  creem_fees:
    "Creem's fee rate × payments (Cost settings), replaced by the payout report's real fees.",
  other: "Anything else: invoices or recurring amounts.",
};

/** Default cost settings, used until a Cost settings row exists. */
export const DEFAULT_COST_SETTINGS = {
  /** Creem: 3.9 % + $0.40 per payment (owner, 2026-11-30). */
  creemFeeBasisPoints: 390,
  creemFeeFixedMicroUsd: 400_000n,
  storageMicroUsdPerGb: null as bigint | null,
  cloudinaryMicroUsdPerCredit: null as bigint | null,
};

/**
 * The provider's search pricing (Klecx `lib/ai/provider-prices.ts`, guide A5
 * §1 and §3): $14 per 1,000 queries, the first 5,000 grounded requests of a
 * month free (account-wide). Klecx counts search cost without the free tier;
 * the monthly P&L takes it off.
 */
export const SEARCH_QUERY_MICRO_USD = 14_000n;
export const SEARCH_FREE_REQUESTS_PER_MONTH = 5_000n;

/** Storage rates are per GB (10^9 bytes) per month. */
export const BYTES_PER_GB = 1_000_000_000n;
