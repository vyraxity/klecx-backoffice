/** Credit amount formatting (integer credits with optional sign and unit). */

export type CreditInput = number | bigint | string | null | undefined;

export type FormatCreditsOptions = {
  /** Prefix positive non-zero amounts with `+` (e.g. `+500 credits`). */
  signed?: boolean;
  /** Append `credit` / `credits` (default `true`). */
  showUnit?: boolean;
};

const INT_FORMATTER = new Intl.NumberFormat("en-US");

export function parseCredits(value: CreditInput): bigint | null {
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

export function formatCredits(
  value: CreditInput,
  opts: FormatCreditsOptions = {}
): string {
  const amount = parseCredits(value);
  if (amount === null) return "—";

  const showUnit = opts.showUnit ?? true;
  const negative = amount < 0n;
  const abs = negative ? -amount : amount;
  const sign = amount === 0n ? "" : negative ? "-" : opts.signed ? "+" : "";
  const num = `${sign}${INT_FORMATTER.format(abs)}`;

  if (!showUnit) return num;
  return `${num} ${abs === 1n ? "credit" : "credits"}`;
}
