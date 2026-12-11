"use client";

import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState } from "@/components/shared/error-state";
import { cn } from "@/lib/utils";

export type SortDirection = "asc" | "desc";

export type DataTableSort = {
  key: string;
  dir: SortDirection;
};

export type DataTableColumn<T> = {
  id: string;
  header: string;
  cell: (row: T) => React.ReactNode;
  align?: "left" | "right";
  /** URL sort key. When provided, clicking the column header toggles sorting in the URL. */
  sortKey?: string;
  headerClassName?: string;
  cellClassName?: string;
};

export type DataTableFilter =
  | {
      type: "text";
      name: string;
      label: string;
      placeholder?: string;
    }
  | {
      type: "select";
      name: string;
      label: string;
      options: readonly { value: string; label: string }[];
      allLabel?: string;
    }
  | {
      type: "date";
      name: string;
      label: string;
    };

export type DataTablePagination = {
  /** Current cursor in the URL (when set, a "First page" control is shown). */
  cursor?: string | null;
  /** Cursor for the next page (older / forward). */
  nextCursor?: string | null;
  /** Optional cursor for the previous page when bidirectional cursors exist. */
  prevCursor?: string | null;
  /** Label for going back to the first page (default `"First"`). */
  firstLabel?: string;
  /** Label for the next cursor button (default `"Next"`). */
  nextLabel?: string;
  /** Label for the previous cursor button (default `"Previous"`). */
  prevLabel?: string;
  /** Optional summary text (e.g. `"Showing 50 rows"`). */
  summary?: string;
};

export type DataTableProps<T> = {
  columns: readonly DataTableColumn<T>[];
  rows: readonly T[];
  rowKey: (row: T) => string;
  caption?: string;
  /** Current sort state (usually read from URL searchParams on the server). */
  sort?: DataTableSort | null;
  /** Filter fields synced with URL query parameters. */
  filters?: readonly DataTableFilter[];
  /** Extra controls placed alongside filters or above the table. */
  toolbar?: React.ReactNode;
  pagination?: DataTablePagination;
  empty?: React.ReactNode;
  error?: {
    message: string;
    requestId?: string | null;
    onRetry?: () => void;
  } | null;
  loading?: boolean;
  /** Override navigation target (useful in tests or embedded tables). */
  onNavigate?: (url: string) => void;
  className?: string;
};

/**
 * Pure URL helper for DataTable: merges query parameter updates while
 * dropping blank values so shareable URLs stay clean.
 */
export function buildTableUrl(
  pathname: string,
  currentParams: URLSearchParams | string,
  updates: Record<string, string | null | undefined>
): string {
  const next = new URLSearchParams(
    typeof currentParams === "string" ? currentParams : currentParams.toString()
  );
  for (const [key, val] of Object.entries(updates)) {
    if (val === null || val === undefined || val === "") {
      next.delete(key);
    } else {
      next.set(key, val);
    }
  }
  const qs = next.toString();
  return qs ? `${pathname}?${qs}` : pathname;
}

/**
 * Shared server-driven table (guide Step 1.4): cursor pagination, column
 * sorting and filters live in the URL, and the table scrolls horizontally
 * inside its card on narrow viewports.
 */
export function DataTable<T>({
  columns,
  rows,
  rowKey,
  caption,
  sort,
  filters,
  toolbar,
  pagination,
  empty,
  error,
  loading = false,
  onNavigate,
  className,
}: DataTableProps<T>) {
  const router = useRouter();
  const pathname = usePathname() || "/";
  const searchParams = useSearchParams();
  const paramsString = searchParams?.toString() ?? "";

  const filterNames = (filters ?? []).map((f) => f.name);
  const initialDraft = () => {
    const map: Record<string, string> = {};
    for (const name of filterNames) {
      map[name] = searchParams?.get(name) ?? "";
    }
    return map;
  };
  const [draft, setDraft] = useState<Record<string, string>>(initialDraft);

  function navigate(updates: Record<string, string | null | undefined>) {
    const url = buildTableUrl(pathname, paramsString, updates);
    if (onNavigate) {
      onNavigate(url);
    } else {
      router.push(url);
    }
  }

  function handleSort(sortKey: string) {
    const isCurrent = sort?.key === sortKey;
    const nextDir: SortDirection =
      isCurrent && sort?.dir === "asc" ? "desc" : "asc";
    navigate({ sort: sortKey, dir: nextDir, cursor: null });
  }

  function handleApplyFilters(e: React.FormEvent) {
    e.preventDefault();
    const updates: Record<string, string | null> = { cursor: null };
    for (const name of filterNames) {
      const value = (draft[name] ?? "").trim();
      updates[name] = value || null;
    }
    navigate(updates);
  }

  function handleClearFilters() {
    const cleared: Record<string, string> = {};
    const updates: Record<string, null> = { cursor: null };
    for (const name of filterNames) {
      cleared[name] = "";
      updates[name] = null;
    }
    setDraft(cleared);
    navigate(updates);
  }

  const hasActiveFilters = filterNames.some(
    (name) => (searchParams?.get(name) ?? "").length > 0
  );

  const hasPagination = Boolean(
    pagination &&
      (pagination.cursor || pagination.nextCursor || pagination.prevCursor)
  );

  return (
    <div className={cn("space-y-4", className)}>
      {(filters && filters.length > 0) || toolbar ? (
        <div className="space-y-3">
          {filters && filters.length > 0 ? (
            <form
              onSubmit={handleApplyFilters}
              className="bg-card rounded-lg border p-3 sm:p-4"
            >
              <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {filters.map((f) => {
                  const id = `filter-${f.name}`;
                  const value = draft[f.name] ?? "";
                  return (
                    <div key={f.name} className="flex flex-col gap-1.5">
                      <Label htmlFor={id}>{f.label}</Label>
                      {f.type === "select" ? (
                        <select
                          id={id}
                          name={f.name}
                          value={value}
                          onChange={(e) =>
                            setDraft((prev) => ({
                              ...prev,
                              [f.name]: e.target.value,
                            }))
                          }
                          className="bg-card h-10 rounded-md border px-2.5 text-sm"
                        >
                          <option value="">{f.allLabel ?? "All"}</option>
                          {f.options.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <Input
                          id={id}
                          name={f.name}
                          type={f.type === "date" ? "date" : "text"}
                          placeholder={f.type === "text" ? f.placeholder : undefined}
                          value={value}
                          onChange={(e) =>
                            setDraft((prev) => ({
                              ...prev,
                              [f.name]: e.target.value,
                            }))
                          }
                        />
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Button type="submit" size="sm">
                    Apply filters
                  </Button>
                  {hasActiveFilters ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={handleClearFilters}
                    >
                      Clear filters
                    </Button>
                  ) : null}
                </div>
                {toolbar}
              </div>
            </form>
          ) : (
            <div className="flex flex-wrap items-center justify-end gap-2">
              {toolbar}
            </div>
          )}
        </div>
      ) : null}

      {error ? (
        <ErrorState
          message={error.message}
          requestId={error.requestId}
          onRetry={error.onRetry}
        />
      ) : loading ? (
        <div
          role="status"
          aria-live="polite"
          className="bg-card text-muted-foreground rounded-lg border px-6 py-12 text-center text-sm"
        >
          Loading…
        </div>
      ) : rows.length === 0 ? (
        empty ?? (
          <EmptyState
            title="No results"
            description={
              hasActiveFilters
                ? "Try adjusting or clearing your filters."
                : undefined
            }
          />
        )
      ) : (
        <div className="bg-card overflow-x-auto rounded-lg border">
          <table className="w-full border-collapse text-sm">
            {caption ? <caption className="sr-only">{caption}</caption> : null}
            <thead className="text-muted-foreground bg-muted/40 border-b">
              <tr>
                {columns.map((col) => {
                  const isSorted = Boolean(col.sortKey && sort?.key === col.sortKey);
                  const ariaSort = col.sortKey
                    ? isSorted
                      ? sort?.dir === "asc"
                        ? "ascending"
                        : "descending"
                      : "none"
                    : undefined;
                  return (
                    <th
                      key={col.id}
                      scope="col"
                      aria-sort={ariaSort}
                      className={cn(
                        "px-3 py-2.5 text-xs font-medium tracking-wide whitespace-nowrap",
                        col.align === "right" ? "text-end" : "text-start",
                        col.headerClassName
                      )}
                    >
                      {col.sortKey ? (
                        <button
                          type="button"
                          onClick={() => handleSort(col.sortKey!)}
                          className={cn(
                            "hover:text-foreground inline-flex items-center gap-1 font-medium transition-colors",
                            col.align === "right" && "flex-row-reverse"
                          )}
                        >
                          <span>{col.header}</span>
                          {isSorted ? (
                            sort?.dir === "asc" ? (
                              <ArrowUp aria-hidden="true" className="h-3.5 w-3.5" />
                            ) : (
                              <ArrowDown aria-hidden="true" className="h-3.5 w-3.5" />
                            )
                          ) : (
                            <ArrowUpDown
                              aria-hidden="true"
                              className="h-3.5 w-3.5 opacity-50"
                            />
                          )}
                        </button>
                      ) : (
                        col.header
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={rowKey(row)}
                  className="hover:bg-muted/30 border-b align-top transition-colors last:border-0"
                >
                  {columns.map((col) => (
                    <td
                      key={col.id}
                      className={cn(
                        "px-3 py-2.5",
                        col.align === "right" ? "text-end" : "text-start",
                        col.cellClassName
                      )}
                    >
                      {col.cell(row)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {hasPagination && pagination ? (
        <nav
          aria-label="Table pagination"
          className="flex flex-wrap items-center justify-between gap-2 text-sm"
        >
          <span className="text-muted-foreground text-xs">
            {pagination.summary ?? ""}
          </span>
          <div className="flex items-center gap-2">
            {pagination.cursor ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => navigate({ cursor: null })}
              >
                {pagination.firstLabel ?? "First"}
              </Button>
            ) : null}
            {pagination.prevCursor ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => navigate({ cursor: pagination.prevCursor })}
              >
                <ChevronLeft aria-hidden="true" className="h-4 w-4" />
                {pagination.prevLabel ?? "Previous"}
              </Button>
            ) : null}
            {pagination.nextCursor ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => navigate({ cursor: pagination.nextCursor })}
              >
                {pagination.nextLabel ?? "Next"}
                <ChevronRight aria-hidden="true" className="h-4 w-4" />
              </Button>
            ) : null}
          </div>
        </nav>
      ) : null}
    </div>
  );
}
