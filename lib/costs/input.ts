/** Parsing what staff type in the cost forms (Step 3.4). */

/** "1,234.56" / "$12" / "0.004" → micro-USD; null when it isn't a non-negative amount with ≤ 6 decimals. */
export function parseUsdToMicro(raw: string): bigint | null {
  const s = raw.trim().replace(/^\$/, "").replace(/,/g, "");
  const m = /^(\d{1,12})(?:\.(\d{1,6}))?$/.exec(s);
  if (!m) return null;
  return BigInt(m[1]!) * 1_000_000n + BigInt((m[2] ?? "").padEnd(6, "0"));
}

/** "3.9" (percent) → 390 basis points; null when not 0–100 with ≤ 2 decimals. */
export function parsePercentToBasisPoints(raw: string): number | null {
  const s = raw.trim().replace(/%$/, "").trim();
  const m = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) return null;
  const bps = Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
  return bps <= 10_000 ? bps : null;
}

/** micro-USD → "12.5" for an input's default value (no currency sign, no grouping). */
export function microToUsdInput(micro: bigint | null | undefined): string {
  if (micro === null || micro === undefined) return "";
  const whole = micro / 1_000_000n;
  const frac = (micro % 1_000_000n)
    .toString()
    .padStart(6, "0")
    .replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole.toString();
}

/** A positive decimal as written on an invoice in another currency ("250000.00"). */
export function parseOriginalAmount(raw: string): string | null {
  const s = raw.trim().replace(/,/g, "");
  return /^\d{1,15}(\.\d{1,4})?$/.test(s) ? s : null;
}

export const CURRENCY_RE = /^[A-Z]{3}$/;
