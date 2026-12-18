"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { runJobAction } from "@/app/(console)/operations/jobs/actions";
import { useAdminAction } from "@/components/admin/use-admin-action";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import { REASON_MIN } from "@/lib/people/account-actions";
import { JOB_DESCRIPTIONS } from "@/lib/jobs/catalog";

type Props = {
  job: string;
  /** From Klecx's list: the job erases people's data (step-up and the job's name typed back). */
  erasesData: boolean;
  /** Klecx holds the job's lease: a run now would be skipped. */
  running?: boolean;
  size?: "sm" | "default";
};

/** "Run now" for one job (Step 6.4), behind a confirmation that names the job and what it does. */
export function RunJobButton({ job, erasesData, running = false, size = "sm" }: Props) {
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const idempotencyKey = useRef("");
  const router = useRouter();
  const { run, pending, error, setError, dialog } = useAdminAction<{ message: string }>();
  const what = JOB_DESCRIPTIONS[job] ?? "Runs this Klecx background job.";
  const effect = erasesData
    ? `${what} This erases data for good and can't be undone. It runs now instead of at its next scheduled time, under the same rules (only what is already due). You'll be asked for a code from your authenticator app.`
    : `${what} It runs now instead of waiting for its schedule, under the same lease as a scheduled run (if a run is already in progress, nothing runs). The page waits until it has finished.`;

  return (
    <span className="inline-flex flex-col items-end gap-1">
      <Button
        type="button"
        size={size}
        variant={erasesData ? "danger" : "outline"}
        disabled={pending}
        title={running ? "A run is in progress: running now would be skipped." : undefined}
        onClick={() => {
          setError(null);
          setDone(null);
          idempotencyKey.current = crypto.randomUUID();
          setOpen(true);
        }}
      >
        {pending ? "Running…" : "Run now"}
      </Button>
      {done ? (
        <span role="status" className="text-muted-foreground max-w-72 text-end text-xs">
          {done}
        </span>
      ) : null}
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={`Run ${job} now`}
        target={`Klecx background job ${job}`}
        effect={effect}
        tone={erasesData ? "danger" : "default"}
        confirmLabel={pending ? "Running…" : "Run now"}
        confirmPhrase={erasesData ? job : undefined}
        reasonMinLength={REASON_MIN}
        pending={pending}
        error={error}
        onConfirm={(reason) =>
          run(
            () =>
              runJobAction({
                job,
                reason,
                confirm: erasesData ? job : undefined,
                idempotencyKey: idempotencyKey.current,
              }),
            (value) => {
              setOpen(false);
              setDone(value.message);
              router.refresh();
            }
          )
        }
      />
      {dialog}
    </span>
  );
}
