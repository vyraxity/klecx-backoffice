import {
  formatCredits,
  parseCredits,
  type CreditInput,
} from "@/lib/format/credits";
import { cn } from "@/lib/utils";

export type CreditsProps = {
  amount: CreditInput;
  signed?: boolean;
  showUnit?: boolean;
  colorize?: boolean;
  fallback?: string;
  className?: string;
};

/** Formats credit balances and adjustments with tabular numerals. */
export function Credits({
  amount,
  signed = false,
  showUnit = true,
  colorize = false,
  fallback = "—",
  className,
}: CreditsProps) {
  const parsed = parseCredits(amount);
  if (parsed === null) {
    return (
      <span className={cn("text-muted-foreground tabular-nums", className)}>
        {fallback}
      </span>
    );
  }

  const toneClass = colorize
    ? parsed > 0n
      ? "text-success"
      : parsed < 0n
        ? "text-danger"
        : undefined
    : undefined;

  return (
    <span
      data-credits={parsed.toString()}
      className={cn("tabular-nums", toneClass, className)}
    >
      {formatCredits(parsed, { signed, showUnit })}
    </span>
  );
}
