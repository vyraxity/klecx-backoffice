import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

export type ReasonFieldProps = {
  id: string;
  value: string;
  onChange: (value: string) => void;
  label?: string;
  placeholder?: string;
  hint?: string;
  error?: string | null;
  required?: boolean;
  disabled?: boolean;
  maxLength?: number;
  rows?: number;
  className?: string;
};

/** The reason every write records in the audit log (guide A7 rule 5, Step 1.4). */
export function ReasonField({
  id,
  value,
  onChange,
  label = "Reason (kept in the audit log)",
  placeholder = "Explain why you're making this change…",
  hint,
  error,
  required = true,
  disabled = false,
  maxLength = 500,
  rows = 2,
  className,
}: ReasonFieldProps) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy =
    [hintId, errorId].filter(Boolean).join(" ") || undefined;

  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <div className="flex items-baseline justify-between gap-2">
        <Label htmlFor={id}>{label}</Label>
        <span className="text-muted-foreground text-xs tabular-nums">
          {value.length}/{maxLength}
        </span>
      </div>
      <textarea
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        required={required}
        disabled={disabled}
        maxLength={maxLength}
        rows={rows}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className="bg-card placeholder:text-muted-foreground aria-invalid:border-danger rounded-md border px-3 py-2 text-sm disabled:opacity-50"
      />
      {hint ? (
        <p id={hintId} className="text-muted-foreground text-xs">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} role="alert" className="text-danger text-xs">
          {error}
        </p>
      ) : null}
    </div>
  );
}
