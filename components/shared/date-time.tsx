"use client";

import { useSyncExternalStore } from "react";
import {
  formatLocalDateTime,
  formatUtc,
  parseDate,
  type DateInput,
  type DateTimeFormat,
} from "@/lib/format/date";
import { cn } from "@/lib/utils";

const noopSubscribe = () => () => {};

/**
 * Formats a timestamp in the admin's local time zone via `Intl`, with the
 * exact UTC timestamp on hover (guide A6, Step 1.4). Renders UTC during SSR
 * and switches to local time on hydration without hydration warnings.
 */
export type DateTimeProps = {
  value: DateInput;
  format?: DateTimeFormat;
  /** Explicit IANA time zone (defaults to the browser's local time zone). */
  timeZone?: string;
  fallback?: string;
  className?: string;
};

export function DateTime({
  value,
  format = "datetime",
  timeZone,
  fallback = "—",
  className,
}: DateTimeProps) {
  const isClient = useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false
  );
  const date = parseDate(value);
  if (!date) {
    return (
      <span className={cn("text-muted-foreground", className)}>{fallback}</span>
    );
  }

  const utc = formatUtc(date);
  const display =
    isClient || timeZone ? formatLocalDateTime(date, format, timeZone) : utc;

  return (
    <time
      dateTime={date.toISOString()}
      title={utc}
      className={cn("tabular-nums", className)}
    >
      {display}
    </time>
  );
}
