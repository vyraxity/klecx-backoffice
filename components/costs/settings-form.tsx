"use client";

import { useState } from "react";
import { saveCostSettingsAction } from "@/app/(console)/costs/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormError } from "@/components/auth/form-message";
import { ReasonField } from "@/components/shared";
import { useAdminAction } from "@/components/admin/use-admin-action";

export type SettingsDefaults = {
  creemFeePercent: string;
  creemFeeFixedUsd: string;
  storageUsdPerGb: string;
  cloudinaryUsdPerCredit: string;
};

/** Cost settings from a month on (`costs.manage`, audited). Earlier months keep the settings they had. */
export function CostSettingsForm({
  defaultMonth,
  defaults,
}: {
  defaultMonth: string;
  defaults: SettingsDefaults;
}) {
  const [effectiveFrom, setEffectiveFrom] = useState(defaultMonth);
  const [v, setV] = useState(defaults);
  const [reason, setReason] = useState("");
  const [saved, setSaved] = useState(false);
  const { run, pending, error, dialog } = useAdminAction<void>();
  const field = (
    id: keyof SettingsDefaults,
    label: string,
    hint: string,
    required = false
  ) => (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={`settings-${id}`}>{label}</Label>
      <Input
        id={`settings-${id}`}
        inputMode="decimal"
        required={required}
        value={v[id]}
        onChange={(e) => setV({ ...v, [id]: e.target.value })}
        aria-describedby={`settings-${id}-hint`}
      />
      <p id={`settings-${id}-hint`} className="text-muted-foreground text-xs">
        {hint}
      </p>
    </div>
  );
  return (
    <form
      className="grid max-w-3xl gap-4 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        setSaved(false);
        run(
          () => saveCostSettingsAction({ effectiveFrom, ...v, reason }),
          () => {
            setSaved(true);
            setReason("");
          }
        );
      }}
    >
      {dialog}
      <div className="flex flex-col gap-1.5 sm:col-span-2">
        <Label htmlFor="settings-from">In force from month</Label>
        <Input
          id="settings-from"
          type="month"
          required
          value={effectiveFrom}
          onChange={(e) => setEffectiveFrom(e.target.value)}
          className="max-w-xs"
        />
      </div>
      {field(
        "creemFeePercent",
        "Creem fee, percent",
        "Of what buyers paid, tax included. Creem's price: 3.9.",
        true
      )}
      {field(
        "creemFeeFixedUsd",
        "Creem fee per payment, USD",
        "Creem's price: 0.40.",
        true
      )}
      {field(
        "storageUsdPerGb",
        "Storage, USD per GB-month (optional)",
        "Fallback storage estimate: Klecx's stored bytes × this rate. Empty = no estimate."
      )}
      {field(
        "cloudinaryUsdPerCredit",
        "Cloudinary, USD per credit (optional)",
        "With Cloudinary usage: credits used × this. Empty = storage × the rate above."
      )}
      <ReasonField
        id="settings-reason"
        value={reason}
        onChange={setReason}
        className="sm:col-span-2"
      />
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save settings"}
        </Button>
        {saved ? (
          <p role="status" className="text-success text-sm">
            Saved.
          </p>
        ) : null}
        <FormError message={error} />
      </div>
    </form>
  );
}
