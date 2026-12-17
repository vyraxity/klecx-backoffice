"use client";

import { useState } from "react";
import { runApprovedAdjustmentAction } from "@/app/(console)/people/[userId]/credit-actions";
import { useAdminAction } from "@/components/admin/use-admin-action";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";

/**
 * Step 5.2: **Run** an approved credit adjustment (guide A3): once, within
 * 24 hours of the approval, by the requester or the approver.
 */
export function RunAdjustmentButton({
  approvalId,
  target,
  change,
}: {
  approvalId: string;
  target: string;
  change: string;
}) {
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const { run, pending, error, setError, dialog } = useAdminAction<{
    message: string;
  }>();
  return (
    <span className="inline-flex flex-col items-end gap-1">
      <Button
        type="button"
        size="sm"
        onClick={() => {
          setError(null);
          setOpen(true);
        }}
      >
        Run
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
        title="Run approved adjustment"
        target={target}
        effect={`Applies the approved change (${change}) now. It can run only once.`}
        requireReason={false}
        confirmLabel="Run"
        pending={pending}
        error={error}
        onConfirm={() =>
          run(
            () => runApprovedAdjustmentAction(approvalId),
            (value) => {
              setOpen(false);
              setDone(value.message);
            }
          )
        }
      />
      {dialog}
    </span>
  );
}
