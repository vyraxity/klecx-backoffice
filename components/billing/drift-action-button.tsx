"use client";

import { useRef, useState } from "react";
import { billingDriftAction } from "@/app/(console)/billing/drift/actions";
import { useAdminAction } from "@/components/admin/use-admin-action";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import { REASON_MIN } from "@/lib/people/account-actions";

/** Billing → Drift's actions (Step 5.5). Labels and effects shown in the confirmation. */
export const DRIFT_BUTTONS = {
  resync: {
    label: "Re-sync from Creem",
    title: "Re-sync from Creem",
    effect:
      "Klecx reads this subscription from Creem now and applies it as the missed webhook would have: status, cancellation, period and plan. The effective plan, collaborator limits and the person's notices follow. No credits are added or removed: if a payment was missed, adjust the credits afterwards.",
  },
  dismiss: {
    label: "Dismiss",
    title: "Dismiss this difference",
    effect:
      "Closes this difference without changing anything in Klecx or Creem (for example, it was fixed in Creem's dashboard, or it doesn't matter). If it is still there tomorrow, the daily check lists it again.",
  },
} as const;

type Props = {
  kind: keyof typeof DRIFT_BUTTONS;
  driftId: string;
  userId: string;
  /** Who/what the action is about, shown in the confirmation. */
  target: string;
};

/** One confirmation-backed button of the Drift page (Step 5.5). */
export function DriftActionButton({ kind, driftId, userId, target }: Props) {
  const def = DRIFT_BUTTONS[kind];
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const idempotencyKey = useRef("");
  const { run, pending, error, setError, dialog } = useAdminAction<{ message: string }>();

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={done !== null}
        onClick={() => {
          setError(null);
          idempotencyKey.current = crypto.randomUUID();
          setOpen(true);
        }}
      >
        {def.label}
      </Button>
      {done ? (
        <span role="status" className="text-muted-foreground max-w-80 text-xs">
          {done}
        </span>
      ) : null}
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={def.title}
        target={target}
        effect={def.effect}
        confirmLabel={def.label}
        reasonMinLength={REASON_MIN}
        pending={pending}
        error={error}
        onConfirm={(reason) =>
          run(
            () => billingDriftAction({ kind, driftId, userId, reason, idempotencyKey: idempotencyKey.current }),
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
