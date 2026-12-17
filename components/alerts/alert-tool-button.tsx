"use client";

import { useState } from "react";
import { alertToolAction } from "@/app/(console)/operations/alerts/actions";
import { useAdminAction } from "@/components/admin/use-admin-action";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import { REASON_MIN } from "@/lib/people/account-actions";

const TOOLS = {
  run: {
    label: "Run checks now",
    title: "Run the alert checks now",
    target: "Klecx's monitoring checks",
    effect:
      "Klecx evaluates every alert now (as its hourly job does), records what fires, clears what stopped and emails what is due. Acknowledged and snoozed alerts aren't emailed.",
  },
  test_error: {
    label: "Send a test error",
    title: "Send a test error",
    target: "Klecx's error reporting (Sentry and logs)",
    effect:
      "Klecx answers one request with a deliberate 500 error and changes nothing else. Then check Sentry: an issue “Monitoring test error (admin drill)” should appear within a few minutes, carrying the request id shown here; Klecx's logs carry the same id.",
  },
} as const;

/** Run the checks, or the Sentry drill (Step 6.3; `alerts.manage`). */
export function AlertToolButton({ kind }: { kind: keyof typeof TOOLS }) {
  const def = TOOLS[kind];
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const { run, pending, error, setError, dialog } = useAdminAction<{ message: string }>();
  return (
    <span className="inline-flex flex-col items-start gap-1">
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => {
          setError(null);
          setDone(null);
          setOpen(true);
        }}
      >
        {def.label}
      </Button>
      {done ? (
        <span role="status" className="text-muted-foreground max-w-96 text-xs">
          {done}
        </span>
      ) : null}
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        tone="default"
        title={def.title}
        target={def.target}
        effect={def.effect}
        confirmLabel={def.label}
        reasonMinLength={REASON_MIN}
        pending={pending}
        error={error}
        onConfirm={(reason) =>
          run(
            () => alertToolAction({ kind, reason }),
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
