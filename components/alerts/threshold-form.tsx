"use client";

import { useRef, useState } from "react";
import { saveAlertThresholdsAction } from "@/app/(console)/operations/alerts/actions";
import { useAdminAction } from "@/components/admin/use-admin-action";
import { FormError } from "@/components/auth/form-message";
import { ReasonField } from "@/components/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { THRESHOLD_FIELDS, UNIT_SUFFIX } from "@/lib/alerts/thresholds";

type Props = {
  /** Field key → value as shown (shares in %). */
  current: Record<string, number>;
  defaults: Record<string, number>;
  canEdit: boolean;
};

/** Operations → Alerts → Thresholds (Step 6.3): every editable threshold, with its default. */
export function ThresholdForm({ current, defaults, canEdit }: Props) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries(current).map(([k, v]) => [k, String(v)]))
  );
  const [reason, setReason] = useState("");
  const [saved, setSaved] = useState<string | null>(null);
  const idempotencyKey = useRef("");
  const { run, pending, error, dialog } = useAdminAction<{ message: string; changed: string[] }>();
  const changed = THRESHOLD_FIELDS.filter((f) => Number(values[f.key]) !== current[f.key]).length;

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        setSaved(null);
        idempotencyKey.current ||= crypto.randomUUID();
        run(
          () =>
            saveAlertThresholdsAction({
              values: Object.fromEntries(Object.entries(values).map(([k, v]) => [k, Number(v)])),
              reason,
              idempotencyKey: idempotencyKey.current,
            }),
          (value) => {
            setSaved(value.message);
            setReason("");
            idempotencyKey.current = "";
          }
        );
      }}
    >
      {dialog}
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-sm">
          <caption className="sr-only">Alert thresholds</caption>
          <thead className="bg-muted/50">
            <tr>
              <th scope="col" className="px-3 py-2 text-start font-medium">
                Threshold
              </th>
              <th scope="col" className="px-3 py-2 text-start font-medium">
                Value
              </th>
              <th scope="col" className="px-3 py-2 text-start font-medium">
                Default
              </th>
            </tr>
          </thead>
          <tbody>
            {THRESHOLD_FIELDS.map((f) => {
              const id = `threshold-${f.key.replace(".", "-")}`;
              return (
                <tr key={f.key} className="border-t align-top">
                  <th scope="row" className="px-3 py-2 text-start font-normal">
                    <Label htmlFor={id} className="font-medium">
                      {f.label}
                    </Label>
                    <p id={`${id}-hint`} className="text-muted-foreground text-xs">
                      {f.help}
                    </p>
                  </th>
                  <td className="px-3 py-2">
                    <span className="flex items-center gap-1.5">
                      <Input
                        id={id}
                        inputMode="decimal"
                        className="w-28"
                        value={values[f.key] ?? ""}
                        disabled={!canEdit || pending}
                        aria-describedby={`${id}-hint`}
                        onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
                      />
                      <span className="text-muted-foreground text-xs">{UNIT_SUFFIX[f.unit]}</span>
                    </span>
                  </td>
                  <td className="text-muted-foreground px-3 py-2 tabular-nums">
                    {defaults[f.key]} {UNIT_SUFFIX[f.unit]}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {canEdit ? (
        <>
          <ReasonField id="thresholds-reason" value={reason} onChange={setReason} className="max-w-2xl" />
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={pending || changed === 0 || reason.trim().length < 3}>
              {pending ? "Saving…" : changed === 0 ? "No changes" : `Save ${changed} change${changed === 1 ? "" : "s"}`}
            </Button>
            {saved ? (
              <p role="status" className="text-success text-sm">
                {saved}
              </p>
            ) : null}
            <FormError message={error} />
          </div>
        </>
      ) : (
        <p className="text-muted-foreground text-sm">Changing thresholds needs the alerts.manage permission.</p>
      )}
    </form>
  );
}
