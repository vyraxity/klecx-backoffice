"use client";

import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { buildTableUrl } from "@/components/shared/data-table";
import { LIMIT_KINDS, type LimitKind } from "@/lib/schemas/klecx/metrics";
import { labelForLimitKind } from "@/lib/metrics/labels";

export type LimitHitsFiltersProps = {
  kind?: LimitKind;
  userId?: string;
  onNavigate?: (url: string) => void;
};

/** URL-synced kind + userId filters for the per-person limit-hits section (Step 6.2). */
export function LimitHitsFilters({
  kind,
  userId,
  onNavigate,
}: LimitHitsFiltersProps) {
  const router = useRouter();
  const pathname = usePathname() || "/operations/metrics";
  const searchParams = useSearchParams();
  const paramsString = searchParams?.toString() ?? "";

  const [selectedKind, setSelectedKind] = useState<string>(kind ?? "");
  const [userInput, setUserInput] = useState<string>(userId ?? "");

  function navigate(updates: Record<string, string | null>) {
    const url = buildTableUrl(pathname, paramsString, {
      ...updates,
      cursor: null,
    });
    if (onNavigate) onNavigate(url);
    else router.push(url);
  }

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmedUser = userInput.trim();
    navigate({
      kind: selectedKind || null,
      userId: trimmedUser || null,
    });
  }

  function onClear() {
    setSelectedKind("");
    setUserInput("");
    navigate({ kind: null, userId: null });
  }

  const hasFilters = Boolean(kind || userId);

  return (
    <form
      onSubmit={onSubmit}
      className="flex flex-wrap items-end gap-3"
      aria-label="Filter plan-limit hits"
    >
      <div className="flex flex-col gap-1">
        <Label htmlFor="limit-hits-kind" className="text-xs">
          Limit kind
        </Label>
        <select
          id="limit-hits-kind"
          value={selectedKind}
          onChange={(e) => {
            const val = e.target.value;
            setSelectedKind(val);
            navigate({
              kind: val || null,
              userId: userInput.trim() || null,
            });
          }}
          className="border-input bg-background h-9 rounded-md border px-2.5 text-sm"
        >
          <option value="">All limit kinds</option>
          {LIMIT_KINDS.map((k) => (
            <option key={k} value={k}>
              {labelForLimitKind(k)}
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-col gap-1">
        <Label htmlFor="limit-hits-user" className="text-xs">
          Person ID
        </Label>
        <Input
          id="limit-hits-user"
          value={userInput}
          onChange={(e) => setUserInput(e.target.value)}
          placeholder="Klecx user ID"
          className="h-9 w-56 font-mono text-xs"
        />
      </div>

      <Button type="submit" size="sm">
        Filter
      </Button>
      {hasFilters ? (
        <Button type="button" size="sm" variant="outline" onClick={onClear}>
          Clear
        </Button>
      ) : null}
    </form>
  );
}
