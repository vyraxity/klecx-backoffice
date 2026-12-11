import { Info } from "lucide-react";
import { cn } from "@/lib/utils";

export type FormulaTooltipProps = {
  /** Short metric name for screen readers. */
  label: string;
  /** Exact formula explanation (guide A5). */
  formula: string;
  className?: string;
};

/**
 * Accessible formula tooltip (guide Step 3.3: "Every number shows how it's
 * computed in a tooltip (A5)"). Uses native `title` plus a CSS hover/focus
 * popover so both pointer and keyboard users can inspect the formula without
 * any inline scripts.
 */
export function FormulaTooltip({
  label,
  formula,
  className,
}: FormulaTooltipProps) {
  return (
    <span className={cn("group relative inline-flex items-center", className)}>
      <button
        type="button"
        title={formula}
        aria-label={`How ${label} is computed`}
        className="text-muted-foreground hover:text-foreground inline-flex h-4 w-4 items-center justify-center rounded-full transition-colors focus-visible:outline-2"
      >
        <Info aria-hidden="true" className="h-3.5 w-3.5" />
      </button>
      {/* `hidden` (not `invisible`) while closed: an invisible box near the
          right edge still widened the page on phones. */}
      <span
        role="tooltip"
        className="bg-card text-card-foreground pointer-events-none absolute start-1/2 bottom-full z-30 mb-2 hidden w-64 max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-md border p-2.5 text-start text-xs leading-relaxed font-normal opacity-0 shadow-md transition-opacity group-focus-within:block group-focus-within:opacity-100 group-hover:block group-hover:opacity-100"
      >
        {formula}
      </span>
    </span>
  );
}

/** Small badge marking figures computed from estimated provider prices. */
export function EstimatedBadge({ className }: { className?: string }) {
  return (
    <span
      title="Computed from Klecx's dated provider price book; compare against vendor invoices in Costs → Vendors & invoices."
      className={cn(
        "border-border bg-muted/70 text-muted-foreground inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-medium tracking-wide uppercase",
        className
      )}
    >
      Estimated
    </span>
  );
}
