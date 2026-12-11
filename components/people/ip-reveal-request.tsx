"use client";

import { useState } from "react";
import { requestIpRevealAction } from "@/app/(console)/people/[userId]/actions";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/auth/form-message";
import { ReasonField } from "@/components/shared";
import { useAdminAction } from "@/components/admin/use-admin-action";

/** "Request to see IP addresses": a reason, then a four-eyes request (Owner or Admin approves). */
export function IpRevealRequest({ userId }: { userId: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const { run, pending, error, dialog } = useAdminAction<{ id: string }>();

  if (!open) {
    return (
      <div>
        <p className="text-muted-foreground mb-3 text-sm">
          Hidden. Seeing them needs a reason and the approval of the Owner or an
          Admin; then you see them for one hour.
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setOpen(true)}
        >
          Request to see IP addresses
        </Button>
      </div>
    );
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(() => requestIpRevealAction(userId, reason));
      }}
      className="flex flex-col gap-2"
    >
      {dialog}
      <ReasonField
        id="ip-reveal-reason"
        value={reason}
        onChange={setReason}
        label="Why do you need them?"
        hint="E.g. an account-takeover check, an abuse report, a dispute. The approver sees this."
        required
        maxLength={500}
      />
      <FormError message={error} />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending || !reason.trim()}>
          Send request
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setOpen(false)}
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}
