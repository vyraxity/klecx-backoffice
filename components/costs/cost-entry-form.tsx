"use client";

import { useState } from "react";
import { addCostEntryAction } from "@/app/(console)/costs/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormError } from "@/components/auth/form-message";
import { useAdminAction } from "@/components/admin/use-admin-action";
import { VENDOR_KEYS, VENDOR_NAMES, type VendorKey } from "@/lib/costs/vendors";

const KINDS = [
  { value: "invoice", label: "Invoice" },
  { value: "recurring", label: "Recurring (every month)" },
  { value: "estimate", label: "Estimate (until invoiced)" },
] as const;

const selectClass =
  "h-10 w-full rounded-md border bg-card px-3 text-sm disabled:opacity-50";

/** Adds an invoice, recurring cost or estimate (`costs.manage`, audited). */
export function CostEntryForm({
  vendor: fixedVendor,
  defaultMonth,
}: {
  vendor?: VendorKey;
  defaultMonth: string;
}) {
  const [vendor, setVendor] = useState<string>(fixedVendor ?? "ai_provider");
  const [kind, setKind] = useState<(typeof KINDS)[number]["value"]>("invoice");
  const [month, setMonth] = useState(defaultMonth);
  const [endMonth, setEndMonth] = useState("");
  const [amountUsd, setAmountUsd] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [originalAmount, setOriginalAmount] = useState("");
  const [note, setNote] = useState("");
  const [saved, setSaved] = useState(false);
  const { run, pending, error, dialog } = useAdminAction<{ id: string }>();
  const foreign = currency.trim().toUpperCase() !== "USD";

  return (
    <form
      className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
      onSubmit={(e) => {
        e.preventDefault();
        setSaved(false);
        run(
          () =>
            addCostEntryAction({
              vendor,
              kind,
              month,
              endMonth: kind === "recurring" ? endMonth : undefined,
              amountUsd,
              currency,
              originalAmount: foreign ? originalAmount : undefined,
              note,
            }),
          () => {
            setSaved(true);
            setAmountUsd("");
            setOriginalAmount("");
            setNote("");
          }
        );
      }}
    >
      {dialog}
      {fixedVendor ? null : (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="entry-vendor">Vendor</Label>
          <select
            id="entry-vendor"
            className={selectClass}
            value={vendor}
            onChange={(e) => setVendor(e.target.value)}
          >
            {VENDOR_KEYS.map((k) => (
              <option key={k} value={k}>
                {VENDOR_NAMES[k]}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="entry-kind">Kind</Label>
        <select
          id="entry-kind"
          className={selectClass}
          value={kind}
          onChange={(e) => setKind(e.target.value as typeof kind)}
        >
          {KINDS.map((k) => (
            <option key={k.value} value={k.value}>
              {k.label}
            </option>
          ))}
        </select>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="entry-month">
          {kind === "recurring" ? "First month" : "Month"}
        </Label>
        <Input
          id="entry-month"
          type="month"
          required
          value={month}
          onChange={(e) => setMonth(e.target.value)}
        />
      </div>
      {kind === "recurring" ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="entry-end">Last month (optional)</Label>
          <Input
            id="entry-end"
            type="month"
            value={endMonth}
            min={month}
            onChange={(e) => setEndMonth(e.target.value)}
            aria-describedby="entry-end-hint"
          />
          <p id="entry-end-hint" className="text-muted-foreground text-xs">
            Empty: every month from the first, until ended.
          </p>
        </div>
      ) : null}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="entry-amount">Amount in USD</Label>
        <Input
          id="entry-amount"
          inputMode="decimal"
          required
          placeholder="125.50"
          value={amountUsd}
          onChange={(e) => setAmountUsd(e.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="entry-currency">Invoice currency</Label>
        <Input
          id="entry-currency"
          maxLength={3}
          value={currency}
          onChange={(e) => setCurrency(e.target.value.toUpperCase())}
          aria-describedby="entry-currency-hint"
        />
        <p id="entry-currency-hint" className="text-muted-foreground text-xs">
          3-letter code, e.g. USD, NGN, EUR.
        </p>
      </div>
      {foreign ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="entry-original">
            Amount in {currency || "that currency"}
          </Label>
          <Input
            id="entry-original"
            inputMode="decimal"
            required
            value={originalAmount}
            onChange={(e) => setOriginalAmount(e.target.value)}
          />
        </div>
      ) : null}
      <div className="flex flex-col gap-1.5 sm:col-span-2 lg:col-span-3">
        <Label htmlFor="entry-note">Note (optional)</Label>
        <Input
          id="entry-note"
          maxLength={300}
          placeholder="Invoice number, plan name…"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2 lg:col-span-3">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Add"}
        </Button>
        {saved ? (
          <p role="status" className="text-success text-sm">
            Saved. The P&L uses it now.
          </p>
        ) : null}
        <FormError message={error} />
      </div>
    </form>
  );
}
