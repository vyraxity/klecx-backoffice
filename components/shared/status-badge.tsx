import { cn } from "@/lib/utils";

export type StatusTone = "neutral" | "success" | "warning" | "danger" | "info";

const TONE_STYLES: Record<StatusTone, string> = {
  neutral: "bg-muted text-foreground border-border",
  success: "bg-success/15 text-success border-success/25",
  warning: "bg-warning/15 text-warning border-warning/25",
  danger: "bg-danger/15 text-danger border-danger/25",
  info: "bg-info/15 text-info border-info/25",
};

const DOT_STYLES: Record<StatusTone, string> = {
  neutral: "bg-muted-foreground",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-danger",
  info: "bg-info",
};

export type StatusBadgeProps = {
  children: React.ReactNode;
  tone?: StatusTone;
  dot?: boolean;
  className?: string;
};

/** Semantic status pill shared across tables, headers, and panels. */
export function StatusBadge({
  children,
  tone = "neutral",
  dot = false,
  className,
}: StatusBadgeProps) {
  return (
    <span
      data-tone={tone}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap",
        TONE_STYLES[tone],
        className
      )}
    >
      {dot ? (
        <span
          aria-hidden="true"
          className={cn("h-1.5 w-1.5 shrink-0 rounded-full", DOT_STYLES[tone])}
        />
      ) : null}
      {children}
    </span>
  );
}
