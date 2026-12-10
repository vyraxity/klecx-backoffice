"use client";

import { useState } from "react";
import { decideApprovalAction } from "@/app/(console)/approvals/actions";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { FormError } from "@/components/auth/form-message";
import { useAdminAction } from "@/components/admin/use-admin-action";

/** Approve or refuse a request (refusing needs a note). Asks for a code the first time in 5 minutes. */
export function DecideApproval({ approvalId }: { approvalId: string }) {
  const [note, setNote] = useState("");
  const { run, pending, error, dialog } = useAdminAction<void>();
  const noteId = `note-${approvalId}`;
  return (
    <div className="mt-3 flex flex-col gap-2">
      {dialog}
      <Label htmlFor={noteId}>Note (required to refuse)</Label>
      <textarea
        id={noteId}
        rows={2}
        maxLength={500}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        className="bg-card rounded-md border px-3 py-2 text-sm"
      />
      <FormError message={error} />
      <div className="flex gap-2">
        <Button
          size="sm"
          disabled={pending}
          onClick={() =>
            run(() => decideApprovalAction(approvalId, "approve", note))
          }
        >
          Approve
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="text-danger"
          disabled={pending || !note.trim()}
          onClick={() =>
            run(() => decideApprovalAction(approvalId, "refuse", note))
          }
        >
          Refuse
        </Button>
      </div>
    </div>
  );
}
