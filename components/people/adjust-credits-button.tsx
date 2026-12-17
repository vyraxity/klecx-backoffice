"use client";

import { useId, useRef, useState } from "react";
import { adjustCreditsAction } from "@/app/(console)/people/[userId]/credit-actions";
import { useAdminAction } from "@/components/admin/use-admin-action";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { REASON_MIN } from "@/lib/people/account-actions";
import { CREDIT_ADJUST_HARD_LIMIT } from "@/lib/permissions/catalog";
import {
  CREDIT_CATEGORIES,
  CREDIT_CATEGORY_LABELS,
  type CreditCategory,
} from "@/lib/schemas/klecx/credits";

const MAX = 1_000_000;

type Props = {
  userId: string;
  /** Shown in the confirmation ("whose credits"). */
  target: string;
  /** The admin's own limits (their roles'), to say up front when approval is needed. */
  limit: number | null;
  dailyLimit: number | null;
  balance: number;
};

/**
 * Step 5.2: **Adjust credits** on the person's Credits tab. Within the admin's
 * limit it runs at once; above it (or above 5,000 for anyone) it becomes an
 * approval request (guide A3). The server decides; the hint is a preview.
 */
export function AdjustCreditsButton({
  userId,
  target,
  limit,
  dailyLimit,
  balance,
}: Props) {
  const [open, setOpen] = useState(false);
  const [direction, setDirection] = useState<"add" | "remove">("add");
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState<CreditCategory | "">("");
  const [done, setDone] = useState<string | null>(null);
  const idempotencyKey = useRef("");
  const { run, pending, error, setError, dialog } = useAdminAction<{
    message: string;
  }>();
  const ids = { amount: useId(), category: useId(), hint: useId() };

  const n = Number(amount);
  const valid = /^\d+$/.test(amount) && n > 0 && n <= MAX && category !== "";
  const delta = direction === "add" ? n : -n;
  const overBalance = direction === "remove" && n > balance;
  const needsApproval =
    valid && (n > CREDIT_ADJUST_HARD_LIMIT || limit === null || n > limit);

  return (
    <span className="inline-flex flex-col items-end gap-1">
      <Button
        type="button"
        size="sm"
        onClick={() => {
          setError(null);
          setDone(null);
          setAmount("");
          setCategory("");
          setDirection("add");
          idempotencyKey.current = crypto.randomUUID();
          setOpen(true);
        }}
      >
        Adjust credits
      </Button>
      {done ? (
        <span
          role="status"
          className="text-muted-foreground max-w-72 text-end text-xs"
        >
          {done}
        </span>
      ) : null}
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Adjust credits"
        target={target}
        effect="Added credits go to the person's top-up balance, which never expires; removed credits come out of the plan balance first, and the balance never goes below 0. The person sees an “Adjustment” line in their credit history. Above your limit, this becomes a request another staff member must approve."
        confirmLabel={
          needsApproval
            ? "Request approval"
            : direction === "add"
              ? "Add credits"
              : "Remove credits"
        }
        reasonMinLength={REASON_MIN}
        fieldsValid={valid && !overBalance}
        pending={pending}
        error={error}
        onConfirm={(reason) =>
          run(
            () =>
              adjustCreditsAction({
                userId,
                delta,
                category: category as CreditCategory,
                reason,
                idempotencyKey: idempotencyKey.current,
              }),
            (value) => {
              setOpen(false);
              setDone(value.message);
            }
          )
        }
      >
        <fieldset className="flex flex-col gap-1.5">
          <legend className="text-sm font-medium">Change</legend>
          <div className="flex gap-4 text-sm">
            {(["add", "remove"] as const).map((d) => (
              <label key={d} className="inline-flex items-center gap-1.5">
                <input
                  type="radio"
                  name={`${ids.amount}-direction`}
                  value={d}
                  checked={direction === d}
                  onChange={() => setDirection(d)}
                  disabled={pending}
                />
                {d === "add" ? "Add" : "Remove"}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={ids.amount}>Credits</Label>
          <Input
            id={ids.amount}
            inputMode="numeric"
            value={amount}
            onChange={(e) =>
              setAmount(e.target.value.replace(/[^\d]/g, "").slice(0, 7))
            }
            disabled={pending}
            aria-describedby={ids.hint}
            autoComplete="off"
          />
          <p
            id={ids.hint}
            className="text-muted-foreground text-xs"
            aria-live="polite"
          >
            {overBalance
              ? `The balance is ${balance.toLocaleString("en-US")} credits: you can't remove more.`
              : needsApproval
                ? "Above what you can adjust alone: this will be sent for approval."
                : `Your limit: ${limit === null ? "none (every adjustment needs approval)" : `${limit.toLocaleString("en-US")} per adjustment`}${dailyLimit !== null ? `, ${dailyLimit.toLocaleString("en-US")} a day` : ""}. Over ${CREDIT_ADJUST_HARD_LIMIT.toLocaleString("en-US")} always needs approval.`}
          </p>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={ids.category}>Category</Label>
          <select
            id={ids.category}
            value={category}
            onChange={(e) => setCategory(e.target.value as CreditCategory | "")}
            disabled={pending}
            className="bg-card h-9 rounded-md border px-2 text-sm"
          >
            <option value="">Choose…</option>
            {CREDIT_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {CREDIT_CATEGORY_LABELS[c]}
              </option>
            ))}
          </select>
        </div>
      </ConfirmDialog>
      {dialog}
    </span>
  );
}
