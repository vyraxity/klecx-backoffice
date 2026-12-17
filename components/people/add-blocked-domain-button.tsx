"use client";

import { useId, useRef, useState } from "react";
import { addBlockedDomainAction } from "@/app/(console)/people/blocked-domains/actions";
import { useAdminAction } from "@/components/admin/use-admin-action";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  BLOCKED_DOMAIN_REASON_MIN,
  normalizeBlockedDomain,
} from "@/lib/people/blocked-domains";

/** People → Blocked domains: add a domain with a reason (Step 4.7, `signups.manage`). */
export function AddBlockedDomainButton() {
  const [open, setOpen] = useState(false);
  const [domain, setDomain] = useState("");
  const idempotencyKey = useRef("");
  const { run, pending, error, setError, dialog } = useAdminAction<{
    domain: string;
    message: string;
  }>();
  const fieldId = useId();
  const normalized = normalizeBlockedDomain(domain);

  return (
    <>
      <Button
        type="button"
        onClick={() => {
          setError(null);
          setDomain("");
          idempotencyKey.current = crypto.randomUUID();
          setOpen(true);
        }}
      >
        Add domain
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Block sign-up email domain"
        target={normalized ?? (domain.trim() || "New domain")}
        effect="New sign-ups and email changes using this domain (or any of its subdomains) will be refused by Klecx within 60 seconds. Existing accounts are not affected."
        tone="danger"
        confirmLabel="Block domain"
        reasonMinLength={BLOCKED_DOMAIN_REASON_MIN}
        fieldsValid={normalized !== null}
        pending={pending}
        error={error}
        onConfirm={(reason) =>
          run(
            () =>
              addBlockedDomainAction({
                domain: normalized ?? domain,
                reason,
                idempotencyKey: idempotencyKey.current,
              }),
            () => setOpen(false)
          )
        }
      >
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={fieldId}>Domain</Label>
          <Input
            id={fieldId}
            value={domain}
            onChange={(e) => setDomain(e.target.value)}
            placeholder="throwaway.example"
            autoComplete="off"
            spellCheck={false}
            maxLength={253}
            disabled={pending}
          />
          <p className="text-muted-foreground text-xs">
            Enter a domain name without <code>@</code> (for example{" "}
            <code>throwaway.example</code>). Subdomains are blocked
            automatically.
          </p>
        </div>
      </ConfirmDialog>
      {dialog}
    </>
  );
}
