"use client";

import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Calendar } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { buildTableUrl } from "@/components/shared/data-table";
import {
  diffUtcDaysInclusive,
  isValidUtcDay,
  MAX_RANGE_DAYS,
  type CostRangePreset,
  type ResolvedCostRange,
} from "@/lib/costs/ranges";
import { cn } from "@/lib/utils";

const PRESET_OPTIONS: readonly {
  id: Exclude<CostRangePreset, "custom">;
  label: string;
}[] = [
  { id: "7d", label: "7 days" },
  { id: "30d", label: "30 days" },
  { id: "90d", label: "90 days" },
  { id: "month", label: "This month" },
  { id: "last_month", label: "Last month" },
];

export type CostRangePickerProps = {
  range: ResolvedCostRange;
  /** Maximum inclusive UTC days allowed (defaults to `MAX_RANGE_DAYS` = 366). */
  maxDays?: number;
  /** Query params to clear whenever the range changes (e.g. pagination `cursor`). */
  clearParams?: readonly string[];
  onNavigate?: (url: string) => void;
  className?: string;
};

/**
 * URL-synced UTC date range picker for the Costs and Metrics screens (Steps 3.3, 6.2).
 * Supports 7/30/90 days, this month, last month, and custom UTC date ranges.
 */
export function CostRangePicker({
  range,
  maxDays = MAX_RANGE_DAYS,
  clearParams,
  onNavigate,
  className,
}: CostRangePickerProps) {
  const router = useRouter();
  const pathname = usePathname() || "/costs";
  const searchParams = useSearchParams();
  const paramsString = searchParams?.toString() ?? "";

  const [showCustom, setShowCustom] = useState(range.preset === "custom");
  const [from, setFrom] = useState(range.from);
  const [to, setTo] = useState(range.to);
  const [error, setError] = useState<string | null>(null);

  function navigate(updates: Record<string, string | null>) {
    const merged: Record<string, string | null> = { ...updates };
    if (clearParams) {
      for (const k of clearParams) merged[k] = null;
    }
    const url = buildTableUrl(pathname, paramsString, merged);
    if (onNavigate) onNavigate(url);
    else router.push(url);
  }

  function selectPreset(preset: Exclude<CostRangePreset, "custom">) {
    setShowCustom(false);
    setError(null);
    navigate({ preset, from: null, to: null });
  }

  function applyCustom(e: React.FormEvent) {
    e.preventDefault();
    if (!isValidUtcDay(from) || !isValidUtcDay(to)) {
      setError("Enter valid UTC dates (YYYY-MM-DD).");
      return;
    }
    const days = diffUtcDaysInclusive(from, to);
    if (days < 1) {
      setError("End date must be on or after start date.");
      return;
    }
    if (days > maxDays) {
      setError(`Range can be at most ${maxDays} days.`);
      return;
    }
    setError(null);
    navigate({ preset: null, from, to });
  }

  return (
    <div
      className={cn(
        "bg-card flex flex-col gap-3 rounded-lg border p-3 sm:p-4",
        className
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="group"
          aria-label="Date range presets"
          className="flex flex-wrap items-center gap-1.5"
        >
          {PRESET_OPTIONS.map((opt) => {
            const active = !showCustom && range.preset === opt.id;
            return (
              <Button
                key={opt.id}
                type="button"
                size="sm"
                variant={active ? "default" : "outline"}
                aria-pressed={active}
                onClick={() => selectPreset(opt.id)}
              >
                {opt.label}
              </Button>
            );
          })}
          <Button
            type="button"
            size="sm"
            variant={showCustom || range.preset === "custom" ? "default" : "outline"}
            aria-pressed={showCustom || range.preset === "custom"}
            onClick={() => {
              setFrom(range.from);
              setTo(range.to);
              setShowCustom((v) => !v);
            }}
          >
            <Calendar aria-hidden="true" className="h-3.5 w-3.5" />
            Custom
          </Button>
        </div>

        <p className="text-muted-foreground text-xs tabular-nums">
          UTC range:{" "}
          <span className="text-foreground font-medium">
            {range.from} to {range.to}
          </span>{" "}
          ({range.days} {range.days === 1 ? "day" : "days"})
        </p>
      </div>

      {showCustom ? (
        <form
          onSubmit={applyCustom}
          className="flex flex-wrap items-end gap-3 border-t pt-3"
        >
          <div className="flex flex-col gap-1">
            <Label htmlFor="cost-range-from">From (UTC)</Label>
            <Input
              id="cost-range-from"
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="h-9 w-40"
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="cost-range-to">To (UTC)</Label>
            <Input
              id="cost-range-to"
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="h-9 w-40"
            />
          </div>
          <Button type="submit" size="sm">
            Apply range
          </Button>
          {error ? (
            <p role="alert" className="text-danger text-xs">
              {error}
            </p>
          ) : null}
        </form>
      ) : null}
    </div>
  );
}
