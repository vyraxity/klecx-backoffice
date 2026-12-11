/**
 * Date/time formatting (guide A6): local time in the admin's time zone via
 * `Intl`, with UTC shown on hover (`DateTime` component).
 */

export type DateInput = Date | string | number | null | undefined;
export type DateTimeFormat = "datetime" | "date" | "time";

export function parseDate(d: DateInput): Date | null {
  if (d === null || d === undefined) return null;
  const date = d instanceof Date ? d : new Date(d);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** "2026-12-10 13:04 UTC" — canonical UTC string used for tooltips and SSR fallback. */
export function formatUtc(d: DateInput): string {
  const date = parseDate(d);
  if (!date) return "—";
  return `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

/** Formats a date in the given time zone (or the runtime's local time zone when omitted). */
export function formatLocalDateTime(
  d: DateInput,
  format: DateTimeFormat = "datetime",
  timeZone?: string
): string {
  const date = parseDate(d);
  if (!date) return "—";

  const options: Intl.DateTimeFormatOptions =
    format === "date"
      ? { dateStyle: "medium", timeZone }
      : format === "time"
        ? { timeStyle: "short", timeZone }
        : { dateStyle: "medium", timeStyle: "short", timeZone };

  return new Intl.DateTimeFormat("en-US", options).format(date);
}
