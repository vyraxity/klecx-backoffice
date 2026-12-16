"use client";

import { useState } from "react";
import { setTicketStatusAction } from "@/app/(console)/support/[ticketId]/actions";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { FormError } from "@/components/auth/form-message";
import { useAdminAction } from "@/components/admin/use-admin-action";
import {
  TICKET_STATUSES,
  TICKET_STATUS_LABELS,
  type KlecxSetTicketStatus,
  type TicketStatus,
} from "@/lib/schemas/klecx/support";

/**
 * Step 4.5: change a ticket's status (`support.manage`). Klecx stores it and
 * the person sees it in Settings → Support. One idempotency key per choice,
 * so a double click never sends two changes.
 */
export function TicketStatusForm({
  ticketId,
  status,
}: {
  ticketId: string;
  status: TicketStatus;
}) {
  const [next, setNext] = useState<TicketStatus>(status);
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [saved, setSaved] = useState<string | null>(null);
  const { run, pending, error, dialog } = useAdminAction<KlecxSetTicketStatus>();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setSaved(null);
        run(
          () => setTicketStatusAction(ticketId, { status: next, idempotencyKey: key }),
          (r) => {
            setKey(crypto.randomUUID());
            setSaved(
              r.changed
                ? `Status set to ${TICKET_STATUS_LABELS[r.status]}.`
                : "The ticket already had this status."
            );
          }
        );
      }}
      className="flex flex-wrap items-end gap-2"
    >
      {dialog}
      <div className="flex flex-col gap-1">
        <Label htmlFor="ticket-status">Status</Label>
        <select
          id="ticket-status"
          value={next}
          onChange={(e) => {
            setNext(e.target.value as TicketStatus);
            setKey(crypto.randomUUID());
          }}
          className="bg-background h-9 rounded-md border px-2 text-sm"
        >
          {TICKET_STATUSES.map((s) => (
            <option key={s} value={s}>
              {TICKET_STATUS_LABELS[s]}
            </option>
          ))}
        </select>
      </div>
      <Button type="submit" size="sm" disabled={pending || next === status}>
        Save status
      </Button>
      <div className="basis-full">
        <FormError message={error} />
        {saved ? (
          <p role="status" className="text-muted-foreground text-xs">
            {saved}
          </p>
        ) : null}
      </div>
    </form>
  );
}
