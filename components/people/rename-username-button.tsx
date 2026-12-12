"use client";

import { useId, useRef, useState } from "react";
import { accountAction } from "@/app/(console)/people/[userId]/account-actions";
import { useAdminAction } from "@/components/admin/use-admin-action";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  ACCOUNT_ACTIONS,
  REASON_MIN,
  USERNAME_PATTERN,
} from "@/lib/people/account-actions";

/** People → Reserved usernames: rename one account (Step 4.2, `users.profile`). */
export function RenameUsernameButton({
  userId,
  target,
}: {
  userId: string;
  target: string;
}) {
  const [open, setOpen] = useState(false);
  const [username, setUsername] = useState("");
  const idempotencyKey = useRef("");
  const { run, pending, error, setError, dialog } = useAdminAction<{
    message: string;
  }>();
  const fieldId = useId();
  const def = ACCOUNT_ACTIONS.rename_username;
  const clean = username.trim().toLowerCase().replace(/^@/, "");

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => {
          setError(null);
          setUsername("");
          idempotencyKey.current = crypto.randomUUID();
          setOpen(true);
        }}
      >
        Rename
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={def.label}
        target={target}
        effect={def.effect}
        tone="default"
        confirmLabel="Rename"
        reasonMinLength={REASON_MIN}
        fieldsValid={USERNAME_PATTERN.test(clean)}
        pending={pending}
        error={error}
        onConfirm={(reason) =>
          run(
            () =>
              accountAction({
                kind: "rename_username",
                userId,
                username: clean,
                reason,
                idempotencyKey: idempotencyKey.current,
              }),
            () => setOpen(false)
          )
        }
      >
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={fieldId}>New username</Label>
          <Input
            id={fieldId}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="new_username"
            autoComplete="off"
            spellCheck={false}
            maxLength={31}
            disabled={pending}
          />
        </div>
      </ConfirmDialog>
      {dialog}
    </>
  );
}
