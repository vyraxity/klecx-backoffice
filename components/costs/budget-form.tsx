"use client";

import { useState } from "react";
import { setVendorBudgetAction } from "@/app/(console)/costs/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormError } from "@/components/auth/form-message";
import { ReasonField } from "@/components/shared";
import { useAdminAction } from "@/components/admin/use-admin-action";

import type { SetVendorBudgetResult } from "@/server/services/cost-entries";

/** A vendor's monthly budget from a month on (`costs.manage`, audited). Empty = no budget. */
export function BudgetForm({
  vendor,
  defaultMonth,
  current,
  onSaved,
}: {
  vendor: string;
  defaultMonth: string;
  current: string;
  onSaved?: () => void;
}) {
  const [effectiveFrom, setEffectiveFrom] = useState(defaultMonth);
  const [amountUsd, setAmountUsd] = useState(current);
  const [reason, setReason] = useState("");
  const [statusMessage, setStatusMessage] = useState<{
    tone: "ok" | "warn";
    text: string;
  } | null>(null);
  const { run, pending, error, dialog } =
    useAdminAction<SetVendorBudgetResult>();
  return (
    <form
      className="grid max-w-2xl gap-4 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        setStatusMessage(null);
        run(
          () =>
            setVendorBudgetAction({ vendor, effectiveFrom, amountUsd, reason }),
          (res) => {
            if (res.klecxSync === "synced") {
              setStatusMessage({
                tone: "ok",
                text: "Saved and synced to Klecx.",
              });
            } else if (res.klecxSync === "failed") {
              setStatusMessage({
                tone: "warn",
                text: `Saved locally, but Klecx sync failed: ${res.klecxError?.message ?? "unreachable"}. Retry from Costs → Budgets.`,
              });
            } else {
              setStatusMessage({ tone: "ok", text: "Saved." });
            }
            setReason("");
            onSaved?.();
          }
        );
      }}
    >
      {dialog}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`budget-from-${vendor}`}>From month</Label>
        <Input
          id={`budget-from-${vendor}`}
          type="month"
          required
          value={effectiveFrom}
          onChange={(e) => setEffectiveFrom(e.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`budget-amount-${vendor}`}>
          Budget in USD per month
        </Label>
        <Input
          id={`budget-amount-${vendor}`}
          inputMode="decimal"
          placeholder="Empty = no budget"
          value={amountUsd}
          onChange={(e) => setAmountUsd(e.target.value)}
        />
      </div>
      <ReasonField
        id={`budget-reason-${vendor}`}
        value={reason}
        onChange={setReason}
        className="sm:col-span-2"
      />
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save budget"}
        </Button>
        {statusMessage ? (
          <p
            role="status"
            className={
              statusMessage.tone === "warn"
                ? "text-warning text-sm"
                : "text-success text-sm"
            }
          >
            {statusMessage.text}
          </p>
        ) : null}
        <FormError message={error} />
      </div>
    </form>
  );
}
