"use client";

import { useId, useRef, useState } from "react";
import { memberLimitGraceAction } from "@/app/(console)/people/member-limit-graces/actions";
import { useAdminAction } from "@/components/admin/use-admin-action";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { REASON_MIN } from "@/lib/people/account-actions";

const MAX_DAYS = 30;

export const GRACE_BUTTONS = {
  extend: {
    label: "Extend",
    title: "Extend grace period",
    effect:
      "Pushes back the grace end date by the chosen number of days (1–30). Enforcement will not suspend collaborators until the new date.",
  },
  restore: {
    label: "Restore",
    title: "Restore within plan limit",
    effect:
      "Un-suspends plan-limit suspended collaborators (oldest added first) up to the owner's current plan limit, notifies restored members, and clears the grace record.",
  },
} as const;

export type GraceButtonKind = keyof typeof GRACE_BUTTONS;

type Props = {
  kind: GraceButtonKind;
  userId: string;
  /** Who the action is about, shown in the confirmation dialog. */
  target: string;
};

/** Confirmation-backed Extend / Restore button on People → Over collaborator limit (Step 4.6). */
export function MemberLimitGraceActionButton({ kind, userId, target }: Props) {
  const def = GRACE_BUTTONS[kind];
  const [open, setOpen] = useState(false);
  const [daysInput, setDaysInput] = useState("7");
  const [done, setDone] = useState<string | null>(null);
  const idempotencyKey = useRef("");
  const { run, pending, error, setError, dialog } = useAdminAction<{ message: string }>();
  const daysFieldId = useId();

  const parsedDays = Number(daysInput);
  const daysOk =
    Number.isInteger(parsedDays) && parsedDays >= 1 && parsedDays <= MAX_DAYS;

  return (
    <span className="inline-flex flex-col items-end gap-1">
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => {
          setError(null);
          setDone(null);
          setDaysInput("7");
          idempotencyKey.current = crypto.randomUUID();
          setOpen(true);
        }}
      >
        {def.label}
      </Button>
      {done ? (
        <span role="status" className="text-muted-foreground max-w-64 text-end text-xs">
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
        fieldsValid={kind === "extend" ? daysOk : true}
        pending={pending}
        error={error}
        onConfirm={(reason) =>
          run(
            () =>
              kind === "extend"
                ? memberLimitGraceAction({
                    kind: "extend",
                    userId,
                    days: parsedDays,
                    reason,
                    idempotencyKey: idempotencyKey.current,
                  })
                : memberLimitGraceAction({
                    kind: "restore",
                    userId,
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
        {kind === "extend" ? (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={daysFieldId}>Days to add (1–{MAX_DAYS})</Label>
            <Input
              id={daysFieldId}
              type="number"
              min={1}
              max={MAX_DAYS}
              step={1}
              value={daysInput}
              onChange={(e) => setDaysInput(e.target.value)}
              disabled={pending}
              aria-describedby={`${daysFieldId}-hint`}
            />
            <p id={`${daysFieldId}-hint`} className="text-muted-foreground text-xs">
              Adds whole days to the current grace end date (or from today if it already passed).
            </p>
          </div>
        ) : null}
      </ConfirmDialog>
      {dialog}
    </span>
  );
}
