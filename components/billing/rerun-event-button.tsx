"use client";

import { useId, useRef, useState } from "react";
import { billingEventAction } from "@/app/(console)/billing/actions";
import { useAdminAction } from "@/components/admin/use-admin-action";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { REASON_MIN } from "@/lib/people/account-actions";

const PERSON_ID = /^[A-Za-z0-9_-]{1,100}$/;

type Props = {
  eventId: string;
  providerEventId: string;
  /** The person the event already belongs to, if any. */
  eventUserId: string | null;
  /**
   * Re-run for a person: `fixed` names them (a suggestion or the person whose
   * page this is), `ask` lets the admin type the Klecx account id.
   */
  forPerson?: { mode: "fixed"; userId: string } | { mode: "ask" };
  size?: "sm" | "default";
};

const EFFECT =
  "Klecx processes the stored event again through the same rules as Creem's webhook: a payment is granted at most once, an older event doesn't change the subscription, a disputed subscription stays disputed. The billing inbox isn't emailed again.";
const EFFECT_FOR_PERSON =
  "This event matched no Klecx account. Klecx applies it to the person below as if their checkout had been found: their subscription takes this Creem subscription, and a payment grants its credits once. Only do this after checking their checkouts and the buyer's email: the wrong person would get the plan.";

/** Re-run a billing event (Step 5.3), with a confirmation, a reason and one idempotency key per opening. */
export function RerunEventButton({ eventId, providerEventId, eventUserId, forPerson, size = "sm" }: Props) {
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const idempotencyKey = useRef("");
  const { run, pending, error, setError, dialog } = useAdminAction<{ message: string }>();
  const id = useId();

  const forUserId = forPerson?.mode === "fixed" ? forPerson.userId : forPerson?.mode === "ask" ? typed.trim() : undefined;
  const label = forPerson ? (forPerson.mode === "fixed" ? `Re-run for ${forPerson.userId}` : "Re-run for a person") : "Re-run";

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <Button
        type="button"
        size={size}
        variant="outline"
        onClick={() => {
          setError(null);
          setDone(null);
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
        title={forPerson ? "Re-run this event for a person" : "Re-run this event"}
        target={`Billing event ${providerEventId}`}
        effect={forPerson ? EFFECT_FOR_PERSON : EFFECT}
        confirmLabel={forPerson ? "Apply to this person" : "Re-run"}
        confirmPhrase={forPerson ? "apply" : undefined}
        reasonMinLength={REASON_MIN}
        fieldsValid={!forPerson || (forUserId !== undefined && PERSON_ID.test(forUserId))}
        pending={pending}
        error={error}
        onConfirm={(reason) =>
          run(
            () =>
              billingEventAction({
                eventId,
                eventUserId,
                ...(forUserId ? { forUserId } : {}),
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
        {forPerson?.mode === "ask" ? (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-person`}>Klecx account id</Label>
            <Input
              id={`${id}-person`}
              value={typed}
              disabled={pending}
              onChange={(e) => setTyped(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              aria-describedby={`${id}-person-hint`}
            />
            <p id={`${id}-person-hint`} className="text-muted-foreground text-xs">
              The id from the person&apos;s page (People → the person → the id under their name).
            </p>
          </div>
        ) : forPerson?.mode === "fixed" ? (
          <p className="text-sm">
            Person: <span className="font-mono text-xs">{forPerson.userId}</span>
          </p>
        ) : null}
      </ConfirmDialog>
      {dialog}
    </span>
  );
}
