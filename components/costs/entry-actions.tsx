"use client";

import { useState } from "react";
import {
  endRecurringCostAction,
  fetchCloudinaryUsageAction,
  removeCostEntryAction,
} from "@/app/(console)/costs/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormError } from "@/components/auth/form-message";
import { ConfirmDialog } from "@/components/shared";
import { useAdminAction } from "@/components/admin/use-admin-action";

/** "Remove" on a cost entry: a confirmation with a reason (audited; the row is kept, marked removed). */
export function RemoveEntryButton({
  entryId,
  label,
}: {
  entryId: string;
  label: string;
}) {
  const [open, setOpen] = useState(false);
  const { run, pending, error, setError, dialog } = useAdminAction<void>();
  return (
    <>
      {dialog}
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => {
          setError(null);
          setOpen(true);
        }}
      >
        Remove
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Remove this entry?"
        target={label}
        effect="The P&L stops counting it. The entry stays in the audit log."
        confirmLabel="Remove"
        pending={pending}
        error={error}
        onConfirm={(reason) =>
          run(
            () => removeCostEntryAction(entryId, reason),
            () => setOpen(false)
          )
        }
      />
    </>
  );
}

/** "End" on a recurring cost: its last month (inclusive). */
export function EndRecurringForm({
  entryId,
  minMonth,
}: {
  entryId: string;
  minMonth: string;
}) {
  const [open, setOpen] = useState(false);
  const [endMonth, setEndMonth] = useState(minMonth);
  const [reason, setReason] = useState("");
  const { run, pending, error, dialog } = useAdminAction<void>();
  if (!open)
    return (
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => setOpen(true)}
      >
        End
      </Button>
    );
  const id = `end-${entryId}`;
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () => endRecurringCostAction(entryId, endMonth, reason),
          () => setOpen(false)
        );
      }}
    >
      {dialog}
      <div className="flex flex-col gap-1">
        <Label htmlFor={`${id}-month`} className="text-xs">
          Last month
        </Label>
        <Input
          id={`${id}-month`}
          type="month"
          required
          min={minMonth}
          value={endMonth}
          onChange={(e) => setEndMonth(e.target.value)}
          className="h-8 w-40"
        />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor={`${id}-reason`} className="text-xs">
          Reason (optional)
        </Label>
        <Input
          id={`${id}-reason`}
          maxLength={500}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          className="h-8 w-48"
        />
      </div>
      <Button type="submit" size="sm" disabled={pending}>
        {pending ? "Saving…" : "Save"}
      </Button>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => setOpen(false)}
      >
        Cancel
      </Button>
      <FormError message={error} />
    </form>
  );
}

const JOB_MESSAGES: Record<string, string> = {
  not_configured:
    "Cloudinary usage isn't configured (CLOUDINARY_USAGE_* variables).",
  unreachable: "Cloudinary couldn't be reached. Try again later.",
  refused:
    "Cloudinary refused the key. Check the CLOUDINARY_USAGE_* variables.",
  bad_response: "Cloudinary's answer couldn't be read.",
};

type JobResult =
  | { status: "skipped"; reason: string }
  | { status: "failed"; reason: string; httpStatus: number | null }
  | {
      status: "ok";
      day: string;
      estimateMicroUsd: number | null;
      basis: string | null;
    };

/** "Fetch usage now" on the Cloudinary vendor page: runs the daily job once (audited). */
export function FetchCloudinaryUsageButton() {
  const [result, setResult] = useState<JobResult | null>(null);
  const { run, pending, error, dialog } = useAdminAction<JobResult>();
  return (
    <div className="flex flex-wrap items-center gap-3">
      {dialog}
      <Button
        type="button"
        variant="outline"
        disabled={pending}
        onClick={() => run(() => fetchCloudinaryUsageAction(), setResult)}
      >
        {pending ? "Fetching…" : "Fetch usage now"}
      </Button>
      {result ? (
        <p role="status" className="text-sm">
          {result.status === "ok"
            ? result.estimateMicroUsd === null
              ? `Usage recorded for ${result.day}. No estimate: set a price per credit or a storage rate in Cost settings.`
              : `Usage recorded for ${result.day}; this month's estimate was updated.`
            : (JOB_MESSAGES[result.reason] ?? "It didn't work.")}
        </p>
      ) : null}
      <FormError message={error} />
    </div>
  );
}
