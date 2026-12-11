/** Calendar months as `yyyy-mm` strings, in UTC (guide A5). */

export const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export function isMonth(v: unknown): v is string {
  return typeof v === "string" && MONTH_RE.test(v);
}

export function monthOf(d: Date): string {
  return d.toISOString().slice(0, 7);
}

export function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return monthOf(d);
}

/** The `count` months ending with `last`, newest first. */
export function monthsBack(last: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) => addMonths(last, -i));
}

export function firstDayOf(month: string): string {
  return `${month}-01`;
}

export function lastDayOf(month: string): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

/** The month's days up to `today` (inclusive): the range sent to Klecx. Null for a future month. */
export function monthRangeUntil(
  month: string,
  today: string
): { from: string; to: string; complete: boolean } | null {
  const from = firstDayOf(month);
  if (from > today) return null;
  const last = lastDayOf(month);
  return last <= today
    ? { from, to: last, complete: last < today }
    : { from, to: today, complete: false };
}

/** "November 2026". */
export function monthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, 1)));
}
