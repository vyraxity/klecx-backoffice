"use client";

import {
  answerOwnershipOfferAction,
  cancelOwnershipOfferAction,
} from "@/app/(console)/admins/actions";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/auth/form-message";
import { useAdminAction } from "@/components/admin/use-admin-action";

/** The open ownership offer: the recipient accepts (step-up) or declines; the Owner can cancel it. */
export function OwnershipOfferBanner(props: {
  transferId: string;
  fromName: string;
  toName: string;
  expiresAt: string;
  viewer: "recipient" | "owner" | "other";
}) {
  const { run, pending, error, dialog } = useAdminAction<void>();
  return (
    <section
      aria-label="Ownership transfer"
      className="border-warning/40 bg-warning/10 mb-6 rounded-lg border p-4 text-sm"
    >
      {dialog}
      {props.viewer === "recipient" ? (
        <>
          <p className="font-medium">
            {props.fromName} offers to make you the Owner.
          </p>
          <p className="text-muted-foreground mt-1">
            You&apos;ll be able to do everything, including transferring
            ownership; {props.fromName} becomes an Admin. The offer is open
            until {props.expiresAt}.
          </p>
          <div className="mt-3 flex gap-2">
            <Button
              disabled={pending}
              onClick={() =>
                run(() => answerOwnershipOfferAction(props.transferId, true))
              }
            >
              Accept and become the Owner
            </Button>
            <Button
              variant="outline"
              disabled={pending}
              onClick={() =>
                run(() => answerOwnershipOfferAction(props.transferId, false))
              }
            >
              Decline
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="font-medium">
            Ownership offered to {props.toName}, open until {props.expiresAt}.
          </p>
          {props.viewer === "owner" ? (
            <Button
              className="mt-3"
              variant="outline"
              size="sm"
              disabled={pending}
              onClick={() =>
                run(() => cancelOwnershipOfferAction(props.transferId))
              }
            >
              Cancel the offer
            </Button>
          ) : null}
        </>
      )}
      <div className="mt-2">
        <FormError message={error} />
      </div>
    </section>
  );
}
