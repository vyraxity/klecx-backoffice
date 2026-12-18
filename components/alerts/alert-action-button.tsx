"use client";

import { useRef, useState } from "react";
import { alertAction } from "@/app/(console)/operations/alerts/actions";
import { useAdminAction } from "@/components/admin/use-admin-action";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { REASON_MIN } from "@/lib/people/account-actions";

/** Snooze lengths offered (Klecx allows 1–72 hours). */
const SNOOZE_HOURS = [1, 4, 12, 24, 48, 72] as const;

const hoursLabel = (h: number) => (h < 24 ? `${h} hour${h === 1 ? "" : "s"}` : `${h / 24} day${h === 24 ? "" : "s"}`);

type Props = {
  kind: "acknowledge" | "snooze";
  alertId: string;
  alertKey: string;
  /** What the alert is, shown in the confirmation. */
  target: string;
};

/** Acknowledge or snooze one alert (Step 6.3), each behind a confirmation. */
export function AlertActionButton({ kind, alertId, alertKey, target }: Props) {
  const [open, setOpen] = useState(false);
  const [hours, setHours] = useState<number>(4);
  const [done, setDone] = useState<string | null>(null);
  const idempotencyKey = useRef("");
  const { run, pending, error, setError, dialog } = useAdminAction<{ message: string }>();
  const label = kind === "acknowledge" ? "Acknowledge" : "Snooze";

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
        {label}
      </Button>
      {done ? (
        <span role="status" className="text-muted-foreground max-w-80 text-xs">
          {done}
        </span>
      ) : null}
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        tone="default"
        title={kind === "acknowledge" ? "Acknowledge this alert" : "Snooze this alert"}
        target={target}
        effect={
          kind === "acknowledge"
            ? "Says someone is on it: Klecx stops emailing this alert while it keeps firing. If it stops and fires again later, it opens again. Nothing else changes."
            : "Klecx stops emailing this alert until the snooze ends, whatever happens meanwhile. The checks still record it. Nothing else changes."
        }
        confirmLabel={label}
        reasonLabel={kind === "acknowledge" ? "Note (what you're doing about it; kept in both audit logs)" : undefined}
        reasonMinLength={REASON_MIN}
        pending={pending}
        error={error}
        onConfirm={(text) =>
          run(
            () =>
              kind === "acknowledge"
                ? alertAction({ kind, alertId, alertKey, note: text, idempotencyKey: idempotencyKey.current })
                : alertAction({ kind, alertId, alertKey, hours, reason: text, idempotencyKey: idempotencyKey.current }),
            (value) => {
              setOpen(false);
              setDone(value.message);
            }
          )
        }
      >
        {kind === "snooze" ? (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`snooze-hours-${alertId}`}>Snooze for</Label>
            <select
              id={`snooze-hours-${alertId}`}
              value={hours}
              onChange={(e) => setHours(Number(e.target.value))}
              disabled={pending}
              className="border-input bg-background h-9 w-40 rounded-md border px-2 text-sm"
            >
              {SNOOZE_HOURS.map((h) => (
                <option key={h} value={h}>
                  {hoursLabel(h)}
                </option>
              ))}
            </select>
          </div>
        ) : null}
      </ConfirmDialog>
      {dialog}
    </span>
  );
}
