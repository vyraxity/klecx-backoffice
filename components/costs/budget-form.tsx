"use client";

import { useState } from "react";
import { setVendorBudgetAction } from "@/app/(console)/costs/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormError } from "@/components/auth/form-message";
import { ReasonField } from "@/components/shared";
import { useAdminAction } from "@/components/admin/use-admin-action";

/** A vendor's monthly budget from a month on (`costs.manage`, audited). Empty = no budget. */
export function BudgetForm({
  vendor,
  defaultMonth,
  current,
}: {
  vendor: string;
  defaultMonth: string;
  current: string;
}) {
  const [effectiveFrom, setEffectiveFrom] = useState(defaultMonth);
  const [amountUsd, setAmountUsd] = useState(current);
  const [reason, setReason] = useState("");
  const [saved, setSaved] = useState(false);
  const { run, pending, error, dialog } = useAdminAction<void>();
  return (
    <form
      className="grid max-w-2xl gap-4 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        setSaved(false);
        run(
          () =>
            setVendorBudgetAction({ vendor, effectiveFrom, amountUsd, reason }),
          () => {
            setSaved(true);
            setReason("");
          }
        );
      }}
    >
      {dialog}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="budget-from">From month</Label>
        <Input
          id="budget-from"
          type="month"
          required
          value={effectiveFrom}
          onChange={(e) => setEffectiveFrom(e.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="budget-amount">Budget in USD per month</Label>
        <Input
          id="budget-amount"
          inputMode="decimal"
          placeholder="Empty = no budget"
          value={amountUsd}
          onChange={(e) => setAmountUsd(e.target.value)}
        />
      </div>
      <ReasonField
        id="budget-reason"
        value={reason}
        onChange={setReason}
        className="sm:col-span-2"
      />
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save budget"}
        </Button>
        {saved ? (
          <p role="status" className="text-success text-sm">
            Saved.
          </p>
        ) : null}
        <FormError message={error} />
      </div>
    </form>
  );
}
