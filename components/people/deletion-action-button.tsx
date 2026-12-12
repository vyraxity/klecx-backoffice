"use client";

import { useId, useRef, useState } from "react";
import { deletionAction } from "@/app/(console)/people/deletions/actions";
import { useAdminAction } from "@/components/admin/use-admin-action";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  IDENTITY_CHECK_MAX,
  IDENTITY_CHECK_MIN,
  REASON_MIN,
} from "@/lib/people/account-actions";

/** What each button does (Step 4.4). Labels and effects shown in the confirmation. */
export const DELETION_BUTTONS = {
  restore: {
    label: "Restore",
    title: "Restore account",
    effect:
      "The account comes back as it was: the person can sign in again, their memberships and Klecx notes return. A cancelled subscription stays cancelled (they can resume it in Plan & billing). The person is emailed.",
    tone: "default",
  },
  erase: {
    label: "Erase now",
    title: "Erase account now",
    effect:
      "Erases the account before its 30 days are over: their workspaces, files, notes and sign-in methods are deleted for good and the account is anonymized. Billing and credit records are kept. This app's internal notes about the person are deleted too. This can't be undone.",
    tone: "danger",
  },
  rerun_export: {
    label: "Re-run",
    title: "Re-run export",
    effect:
      "Builds the person's data export again, as a new export. They get the usual email with the download link when it's ready.",
    tone: "default",
  },
  allow_extra_export: {
    label: "Allow one more",
    title: "Allow one more export",
    effect:
      "The person's next export request goes through even inside the one-per-day limit, once.",
    tone: "default",
  },
} as const;

export type DeletionButtonKind = keyof typeof DELETION_BUTTONS;

type Props = {
  kind: DeletionButtonKind;
  userId: string;
  /** Who/what the action is about, shown in the confirmation. */
  target: string;
  /** For `rerun_export`. */
  exportId?: string;
  variant?: "outline" | "danger";
};

/** One confirmation-backed button of People → Deletions or the Exports tab (Step 4.4). */
export function DeletionActionButton({ kind, userId, target, exportId, variant }: Props) {
  const def = DELETION_BUTTONS[kind];
  const [open, setOpen] = useState(false);
  const [identityCheck, setIdentityCheck] = useState("");
  const [done, setDone] = useState<string | null>(null);
  const idempotencyKey = useRef("");
  const { run, pending, error, setError, dialog } = useAdminAction<{ message: string }>();
  const fieldId = useId();
  const needsIdentity = kind === "restore";
  const identityOk =
    identityCheck.trim().length >= IDENTITY_CHECK_MIN &&
    identityCheck.trim().length <= IDENTITY_CHECK_MAX;

  return (
    <span className="inline-flex flex-col items-end gap-1">
      <Button
        type="button"
        size="sm"
        variant={variant ?? (def.tone === "danger" ? "danger" : "outline")}
        onClick={() => {
          setError(null);
          setDone(null);
          setIdentityCheck("");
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
        tone={def.tone}
        confirmLabel={def.label}
        confirmPhrase={kind === "erase" ? "erase" : undefined}
        reasonMinLength={REASON_MIN}
        fieldsValid={needsIdentity ? identityOk : true}
        pending={pending}
        error={error}
        onConfirm={(reason) =>
          run(
            () =>
              deletionAction({
                kind,
                userId,
                reason,
                idempotencyKey: idempotencyKey.current,
                identityCheck: identityCheck.trim(),
                exportId: exportId ?? "",
              } as Parameters<typeof deletionAction>[0]),
            (value) => {
              setOpen(false);
              setDone(value.message);
            }
          )
        }
      >
        {needsIdentity ? (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={fieldId}>How did you verify the person?</Label>
            <textarea
              id={fieldId}
              value={identityCheck}
              onChange={(e) => setIdentityCheck(e.target.value)}
              rows={3}
              maxLength={IDENTITY_CHECK_MAX}
              disabled={pending}
              aria-describedby={`${fieldId}-hint`}
              className="bg-card placeholder:text-muted-foreground rounded-md border px-3 py-2 text-sm disabled:opacity-50"
              placeholder="e.g. replied from the account's email address and confirmed the last invoice amount"
            />
            <p id={`${fieldId}-hint`} className="text-muted-foreground text-xs">
              Kept in Klecx&apos;s audit log only ({IDENTITY_CHECK_MIN}–{IDENTITY_CHECK_MAX} characters).
            </p>
          </div>
        ) : null}
      </ConfirmDialog>
      {dialog}
    </span>
  );
}
