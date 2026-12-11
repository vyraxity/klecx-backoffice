/**
 * Micro-USD formatting (guide A5): all monetary amounts are stored as integer
 * micro-USD (1 USD = 1,000,000) so sums never drift. Formatting uses BigInt
 * arithmetic to preserve precision across large aggregates.
 */

export const MICRO_USD_PER_USD = 1_000_000n;
const MICRO_USD_PER_CENT = 10_000n;
const HALF_CENT = 5_000n;

export type MicroUsdInput = number | bigint | string | null | undefined;

export type MoneyPrecision = "cents" | "auto" | "exact";

export type FormatMoneyOptions = {
  /**
   * - `cents` (default): 2 decimal places (`$12.34`), half-up rounding.
   * - `auto`: 2 decimal places normally, or exact sub-cent precision when
   *   `0 < |amount| < $0.01` (e.g. `$0.0045`).
   * - `exact`: full precision up to 6 decimal places, trailing zeros trimmed
   *   down to at least 2 decimal places (`$1.505`, `$1.50`).
   */
  precision?: MoneyPrecision;
  /** Prefix positive non-zero amounts with `+` (useful for margins/deltas). */
  signed?: boolean;
};

const INT_FORMATTER = new Intl.NumberFormat("en-US");

export function parseMicroUsd(value: MicroUsdInput): bigint | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "bigint") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    return BigInt(Math.round(value));
  }
  const trimmed = value.trim();
  if (!/^-?\d+$/.test(trimmed)) return null;
  return BigInt(trimmed);
}

/** Formats integer micro-USD as USD (e.g. `1_500_000` → `"$1.50"`). */
export function formatMicroUsd(
  value: MicroUsdInput,
  opts: FormatMoneyOptions = {}
): string {
  const micro = parseMicroUsd(value);
  if (micro === null) return "—";

  const precision = opts.precision ?? "cents";
  const negative = micro < 0n;
  const abs = negative ? -micro : micro;

  let dollars: bigint;
  let frac: string;

  const useExact =
    precision === "exact" ||
    (precision === "auto" && abs > 0n && abs < MICRO_USD_PER_CENT);

  if (useExact) {
    dollars = abs / MICRO_USD_PER_USD;
    const rem = abs % MICRO_USD_PER_USD;
    const raw = rem.toString().padStart(6, "0");
    // Trim trailing zeros while keeping at least 2 fractional digits.
    let end = 6;
    while (end > 2 && raw[end - 1] === "0") end--;
    frac = raw.slice(0, end);
  } else {
    // Round half-up to the nearest cent (10,000 micro-USD).
    const roundedCents = (abs + HALF_CENT) / MICRO_USD_PER_CENT;
    dollars = roundedCents / 100n;
    const cents = roundedCents % 100n;
    frac = cents.toString().padStart(2, "0");
  }

  // Avoid "-$0.00" or "+$0.00" when rounding collapses a tiny value to zero.
  const isZeroDisplay = dollars === 0n && /^0+$/.test(frac);
  const sign = isZeroDisplay ? "" : negative ? "-" : opts.signed ? "+" : "";

  return `${sign}$${INT_FORMATTER.format(dollars)}.${frac}`;
}

/** True when `value` has sub-cent precision that `cents` rounding would hide. */
export function hasSubCentPrecision(value: MicroUsdInput): boolean {
  const micro = parseMicroUsd(value);
  if (micro === null) return false;
  return micro % MICRO_USD_PER_CENT !== 0n;
}
