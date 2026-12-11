import { cn } from "@/lib/utils";

export type KeyValueItem = {
  label: string;
  value: React.ReactNode;
  mono?: boolean;
  span?: 2 | "full";
  hidden?: boolean;
};

export type KeyValueProps = {
  items: readonly KeyValueItem[];
  title?: string;
  description?: string;
  columns?: 1 | 2 | 3 | 4;
  variant?: "card" | "plain";
  className?: string;
};

const GRID_COLUMNS: Record<NonNullable<KeyValueProps["columns"]>, string> = {
  1: "grid-cols-1",
  2: "grid-cols-1 sm:grid-cols-2",
  3: "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3",
  4: "grid-cols-2 sm:grid-cols-4",
};

/** Structured key-value summary panel for account, admin, and resource details. */
export function KeyValue({
  items,
  title,
  description,
  columns = 3,
  variant = "card",
  className,
}: KeyValueProps) {
  const visible = items.filter((item) => !item.hidden);
  return (
    <section
      className={cn(
        variant === "card" ? "bg-card rounded-lg border p-4 sm:p-5" : "",
        className
      )}
    >
      {title || description ? (
        <div className="mb-4">
          {title ? <h2 className="text-sm font-semibold">{title}</h2> : null}
          {description ? (
            <p className="text-muted-foreground mt-0.5 text-xs">
              {description}
            </p>
          ) : null}
        </div>
      ) : null}
      <dl
        className={cn(
          "grid gap-x-6 gap-y-4 text-sm",
          GRID_COLUMNS[columns]
        )}
      >
        {visible.map((item) => {
          const isEmpty =
            item.value === null ||
            item.value === undefined ||
            item.value === "";
          return (
            <div
              key={item.label}
              className={cn(
                "min-w-0",
                item.span === "full" && "col-span-full",
                item.span === 2 && "sm:col-span-2"
              )}
            >
              <dt className="text-muted-foreground text-xs font-medium">
                {item.label}
              </dt>
              <dd
                className={cn(
                  "mt-1 break-words",
                  item.mono && "font-mono text-xs",
                  isEmpty && "text-muted-foreground"
                )}
              >
                {isEmpty ? "—" : item.value}
              </dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}
