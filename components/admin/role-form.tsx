"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  createRoleAction,
  updateRoleAction,
} from "@/app/(console)/roles/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormError } from "@/components/auth/form-message";
import { ReasonField } from "@/components/admin/reason-field";
import { useAdminAction } from "@/components/admin/use-admin-action";
import {
  CREDIT_ADJUST_HARD_LIMIT,
  GRANTABLE_PERMISSIONS,
  PERMISSION_AREAS,
  PERMISSIONS,
} from "@/lib/permissions/catalog";

type Initial = {
  name: string;
  description: string;
  permissions: string[];
  creditAdjustLimit: number | null;
  creditAdjustDailyLimit: number | null;
};

/**
 * Create or edit a custom role: permission checkboxes grouped by area, and
 * the credit limits (only with "Adjust credits"). Permissions the editor
 * doesn't hold are disabled; the server checks it again.
 */
export function RoleForm({
  roleId,
  initial,
  held,
}: {
  roleId?: string;
  initial?: Initial;
  held: string[];
}) {
  const router = useRouter();
  const [name, setName] = useState(initial?.name ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [perms, setPerms] = useState<string[]>(initial?.permissions ?? []);
  const [limit, setLimit] = useState(
    initial?.creditAdjustLimit?.toString() ?? ""
  );
  const [daily, setDaily] = useState(
    initial?.creditAdjustDailyLimit?.toString() ?? ""
  );
  const [reason, setReason] = useState("");
  const [saved, setSaved] = useState(false);
  const { run, pending, error, dialog } = useAdminAction<unknown>();
  const heldSet = new Set(held);
  const canAdjust = perms.includes("credits.adjust");
  const toNumber = (v: string) => (v.trim() === "" ? null : Number(v));

  return (
    <form
      className="flex max-w-3xl flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        setSaved(false);
        const input = {
          name,
          description,
          permissions: perms,
          creditAdjustLimit: canAdjust ? toNumber(limit) : null,
          creditAdjustDailyLimit: canAdjust ? toNumber(daily) : null,
          reason,
        };
        if (roleId) {
          run(
            () => updateRoleAction(roleId, input),
            () => {
              setSaved(true);
              setReason("");
            }
          );
        } else {
          run(
            () => createRoleAction(input),
            (v) => router.push(`/roles/${(v as { id: string }).id}`)
          );
        }
      }}
    >
      {dialog}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="role-name">Name</Label>
        <Input
          id="role-name"
          required
          maxLength={60}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="role-description">Description</Label>
        <Input
          id="role-description"
          maxLength={300}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>
      {PERMISSION_AREAS.map((area) => {
        const inArea = PERMISSIONS.filter(
          (p) => p.area === area && GRANTABLE_PERMISSIONS.includes(p.key)
        );
        if (inArea.length === 0) return null;
        return (
          <fieldset
            key={area}
            className="bg-card flex flex-col gap-2 rounded-lg border p-4"
          >
            <legend className="px-1 text-sm font-semibold">{area}</legend>
            {inArea.map((p) => {
              const mine = heldSet.has(p.key);
              return (
                <label
                  key={p.key}
                  className={`flex items-start gap-2 text-sm ${mine ? "" : "opacity-60"}`}
                >
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={perms.includes(p.key)}
                    disabled={!mine}
                    onChange={(e) =>
                      setPerms(
                        e.target.checked
                          ? [...perms, p.key]
                          : perms.filter((k) => k !== p.key)
                      )
                    }
                  />
                  <span>
                    <span className="font-medium">{p.label}</span>{" "}
                    <code className="text-muted-foreground text-xs">
                      {p.key}
                    </code>
                    {p.stepUp ? (
                      <span className="text-muted-foreground ms-1 text-xs">
                        (asks for a code)
                      </span>
                    ) : null}
                    <span className="text-muted-foreground block text-xs">
                      {p.description}
                      {mine
                        ? ""
                        : " (You don't have this permission, so you can't give it.)"}
                    </span>
                  </span>
                </label>
              );
            })}
          </fieldset>
        );
      })}
      {canAdjust ? (
        <fieldset className="bg-card grid gap-4 rounded-lg border p-4 sm:grid-cols-2">
          <legend className="px-1 text-sm font-semibold">
            Credit adjustments without approval
          </legend>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="role-limit">
              Per adjustment (credits, up to {CREDIT_ADJUST_HARD_LIMIT})
            </Label>
            <Input
              id="role-limit"
              type="number"
              min={0}
              max={CREDIT_ADJUST_HARD_LIMIT}
              step={1}
              required
              value={limit}
              onChange={(e) => setLimit(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="role-daily">
              Per day (credits; empty = no daily limit)
            </Label>
            <Input
              id="role-daily"
              type="number"
              min={0}
              step={1}
              value={daily}
              onChange={(e) => setDaily(e.target.value)}
            />
          </div>
          <p className="text-muted-foreground text-xs sm:col-span-2">
            Above these, an adjustment needs a second person&apos;s approval.
            Above {CREDIT_ADJUST_HARD_LIMIT} credits it always does, whoever
            asks.
          </p>
        </fieldset>
      ) : null}
      <ReasonField id="role-reason" value={reason} onChange={setReason} />
      <FormError message={error} />
      {saved ? (
        <p role="status" className="text-success text-sm">
          Role saved.
        </p>
      ) : null}
      <div>
        <Button type="submit" disabled={pending || perms.length === 0}>
          {pending ? "Saving…" : roleId ? "Save the role" : "Create the role"}
        </Button>
      </div>
    </form>
  );
}
