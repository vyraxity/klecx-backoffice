"use client";

import { useRef, useState } from "react";
import { removeBlockedDomainAction } from "@/app/(console)/people/blocked-domains/actions";
import { useAdminAction } from "@/components/admin/use-admin-action";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import { BLOCKED_DOMAIN_REASON_MIN } from "@/lib/people/blocked-domains";

/** People → Blocked domains: remove an admin-blocked domain (Step 4.7, `signups.manage`). */
export function RemoveBlockedDomainButton({ domain }: { domain: string }) {
  const [open, setOpen] = useState(false);
  const idempotencyKey = useRef("");
  const { run, pending, error, setError, dialog } = useAdminAction<{
    domain: string;
    message: string;
  }>();

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => {
          setError(null);
          idempotencyKey.current = crypto.randomUUID();
          setOpen(true);
        }}
      >
        Remove
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Remove blocked domain"
        target={domain}
        effect="New sign-ups and email changes from this domain (and its subdomains) will be allowed again within 60 seconds, unless it is also covered by a parent domain or the built-in list."
        tone="default"
        confirmLabel="Remove domain"
        reasonMinLength={BLOCKED_DOMAIN_REASON_MIN}
        pending={pending}
        error={error}
        onConfirm={(reason) =>
          run(
            () =>
              removeBlockedDomainAction({
                domain,
                reason,
                idempotencyKey: idempotencyKey.current,
              }),
            () => setOpen(false)
          )
        }
      />
      {dialog}
    </>
  );
}
