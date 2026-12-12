"use client";

import { useState } from "react";
import {
  changeEmailAction,
  removeSignInMethodAction,
  sendPasswordLinkAction,
} from "@/app/(console)/people/[userId]/recovery-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { useAdminAction } from "@/components/admin/use-admin-action";
import { signInMethodLabel } from "@/lib/schemas/klecx/recovery";

/**
 * Step 4.3 — the Recovery panel's checklist and three actions. Nothing is
 * enabled until every checklist item is ticked; each action then opens a
 * confirmation naming the person and the effect, asks for a reason and (on the
 * server) a fresh authenticator code. The identity-check note goes to Klecx's
 * history of the person.
 */

export const RECOVERY_CHECKLIST = [
  "The request names this account: its username, or an email address you found it by.",
  "They answered details only the account holder would know: plan and last payment date or amount (Plan panel), the Creem receipt number, the month they signed up, the sign-in methods they used. (Workspace titles can't be checked here: the backoffice never sees them.)",
  "For a lost inbox, the message comes from the new address, and you've replied there and they answered.",
  "Nothing feels off (pressure, urgency, details that changed). If something does, stop and ask Trust & Safety.",
  "You will write what you checked in the identity-check note.",
] as const;

type Props = {
  userId: string;
  /** The person's email (pii) or their id: named in every confirmation. */
  targetLabel: string;
  /** Sign-in methods (null without `users.pii`). */
  methods: string[] | null;
  deleted: boolean;
};

const newKey = () => crypto.randomUUID();

export function RecoveryForms({ userId, targetLabel, methods, deleted }: Props) {
  const [checked, setChecked] = useState<boolean[]>(
    RECOVERY_CHECKLIST.map(() => false)
  );
  const [identityCheck, setIdentityCheck] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [provider, setProvider] = useState(methods?.[0] ?? "");
  const [withLink, setWithLink] = useState(false);
  const [open, setOpen] = useState<null | "email" | "link" | "method">(null);
  const [idemKey, setIdemKey] = useState(newKey);
  const [done, setDone] = useState<string | null>(null);
  const { run, pending, error, setError, dialog } = useAdminAction<unknown>();

  const ready = checked.every(Boolean);
  const noteOk = identityCheck.trim().length >= 10;
  const lastMethod = methods !== null && methods.length === 1;

  function openDialog(which: "email" | "link" | "method") {
    setError(null);
    setDone(null);
    setIdemKey(newKey());
    setOpen(which);
  }

  function finish(message: string) {
    setOpen(null);
    setDone(message);
    setNewEmail("");
    setWithLink(false);
  }

  if (deleted) {
    return (
      <p className="text-sm">
        This account is deleted. Restore it first (Deletions); recovery actions
        are refused on deleted accounts.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {dialog}
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">
          Before you act, check that:
        </legend>
        {RECOVERY_CHECKLIST.map((item, i) => (
          <label key={i} className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={checked[i]}
              onChange={(e) =>
                setChecked((c) => c.map((v, j) => (j === i ? e.target.checked : v)))
              }
            />
            <span>{item}</span>
          </label>
        ))}
      </fieldset>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="recovery-identity-check">
          Identity-check note (saved in the person&apos;s history in Klecx)
        </Label>
        <textarea
          id="recovery-identity-check"
          value={identityCheck}
          onChange={(e) => setIdentityCheck(e.target.value)}
          rows={2}
          maxLength={500}
          disabled={!ready}
          aria-describedby="recovery-identity-check-hint"
          className="border-input bg-background rounded-md border px-3 py-2 text-sm disabled:opacity-50"
        />
        <p id="recovery-identity-check-hint" className="text-muted-foreground text-xs">
          What you verified and how, e.g. &quot;Wrote from the new address;
          confirmed Lite plan and the 3 Dec payment amount.&quot; At least 10
          characters. Never paste passwords or codes.
        </p>
      </div>

      {done ? (
        <p role="status" className="text-success text-sm">
          {done}
        </p>
      ) : null}

      <section aria-labelledby="recovery-email-heading" className="flex flex-col gap-2">
        <h3 id="recovery-email-heading" className="text-sm font-medium">
          Change the email address
        </h3>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="recovery-new-email">New email address</Label>
          <Input
            id="recovery-new-email"
            type="email"
            autoComplete="off"
            value={newEmail}
            onChange={(e) => setNewEmail(e.target.value)}
            disabled={!ready}
          />
        </div>
        <div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!ready || !noteOk || !newEmail.trim()}
            onClick={() => openDialog("email")}
          >
            Change email…
          </Button>
        </div>
      </section>

      <section aria-labelledby="recovery-method-heading" className="flex flex-col gap-2">
        <h3 id="recovery-method-heading" className="text-sm font-medium">
          Remove a sign-in method
        </h3>
        {methods === null ? (
          <p className="text-muted-foreground text-sm">
            Seeing the sign-in methods needs users.pii.
          </p>
        ) : methods.length === 0 ? (
          <p className="text-muted-foreground text-sm">No sign-in method left.</p>
        ) : (
          <>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="recovery-provider">Method</Label>
              <select
                id="recovery-provider"
                value={provider}
                onChange={(e) => setProvider(e.target.value)}
                disabled={!ready}
                className="border-input bg-background h-9 w-fit rounded-md border px-2 text-sm"
              >
                {methods.map((m) => (
                  <option key={m} value={m}>
                    {signInMethodLabel(m)}
                  </option>
                ))}
              </select>
            </div>
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-1"
                checked={withLink || lastMethod}
                disabled={!ready || lastMethod}
                onChange={(e) => setWithLink(e.target.checked)}
              />
              <span>
                Also send a set-password link
                {lastMethod ? " (required: it is their only way to sign in)" : ""}
              </span>
            </label>
            <div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!ready || !noteOk || !provider}
                onClick={() => openDialog("method")}
              >
                Remove sign-in method…
              </Button>
            </div>
          </>
        )}
      </section>

      <section aria-labelledby="recovery-link-heading" className="flex flex-col gap-2">
        <h3 id="recovery-link-heading" className="text-sm font-medium">
          Send a set-password link
        </h3>
        <p className="text-muted-foreground text-sm">
          Emails the account&apos;s current address a link (valid 1 hour) to set
          a new password. It works for Google- or GitHub-only accounts too: the
          link adds a password.
        </p>
        <div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!ready}
            onClick={() => openDialog("link")}
          >
            Send set-password link…
          </Button>
        </div>
      </section>

      <ConfirmDialog
        open={open === "email"}
        onOpenChange={(o) => !o && setOpen(null)}
        title="Change this account's email?"
        target={targetLabel}
        effect={`The address becomes ${newEmail.trim().toLowerCase()} (marked verified). The person is signed out everywhere, and both the old and the new address get an email. Needs a fresh authenticator code.`}
        confirmLabel="Change email"
        pending={pending}
        error={error}
        onConfirm={(reason) =>
          run(
            () =>
              changeEmailAction(userId, {
                newEmail,
                identityCheck,
                reason,
                idempotencyKey: idemKey,
              }),
            () => finish("Email changed. The person was signed out and both addresses were emailed.")
          )
        }
      />
      <ConfirmDialog
        open={open === "method"}
        onOpenChange={(o) => !o && setOpen(null)}
        title={`Remove ${signInMethodLabel(provider)} sign-in?`}
        target={targetLabel}
        effect={`${signInMethodLabel(provider)} stops signing in to this account and the person is signed out everywhere.${withLink || lastMethod ? " A set-password link is emailed first; if it can't be sent, nothing is removed." : ""} Needs a fresh authenticator code.`}
        confirmLabel="Remove"
        pending={pending}
        error={error}
        onConfirm={(reason) =>
          run(
            () =>
              removeSignInMethodAction(userId, {
                provider,
                identityCheck,
                sendPasswordLink: withLink || lastMethod,
                reason,
                idempotencyKey: idemKey,
              }),
            () => finish("Sign-in method removed. The person was signed out and emailed.")
          )
        }
      />
      <ConfirmDialog
        open={open === "link"}
        onOpenChange={(o) => !o && setOpen(null)}
        title="Send a set-password link?"
        target={targetLabel}
        effect="Emails the account's current address a link, valid 1 hour, to set a new password. Nothing changes until it is used. Needs a fresh authenticator code."
        confirmLabel="Send link"
        tone="default"
        pending={pending}
        error={error}
        onConfirm={(reason) =>
          run(
            () => sendPasswordLinkAction(userId, { reason, idempotencyKey: idemKey }),
            () => finish("Set-password link sent to the account's email address.")
          )
        }
      />
    </div>
  );
}
