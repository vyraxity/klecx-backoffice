"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormError } from "@/components/auth/form-message";
import { ReasonField } from "@/components/shared/reason-field";
import { useModalFocus } from "@/lib/a11y/use-modal-focus";

export type ConfirmDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** The specific account, switch, or record affected (guide A7 rule 6). */
  target: string;
  /** Plain description of what will happen when confirmed. */
  effect: string;
  /** Require an audit-log reason before confirming (default `true`). */
  requireReason?: boolean;
  /** Optional phrase the admin must type verbatim to unlock confirmation (e.g. `"pause ai"`). */
  confirmPhrase?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "danger" | "default";
  pending?: boolean;
  error?: string | null;
  onConfirm: (reason: string) => void | Promise<void>;
  /** Extra fields shown above the reason (Step 4.2: a checkbox, a new username, an identity-check note). */
  children?: ReactNode;
  /** False while those extra fields aren't valid yet (default `true`). */
  fieldsValid?: boolean;
  /** Shortest accepted reason (default 1 character). */
  reasonMinLength?: number;
  /** The reason field's label (Step 6.3: an alert's acknowledgement note). */
  reasonLabel?: string;
};

/**
 * Confirmation modal for destructive or high-impact actions (guide Step 1.4,
 * A7 rule 6). Rendered in a portal so it never nests inside another form.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  target,
  effect,
  requireReason = true,
  confirmPhrase,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  tone = "danger",
  pending = false,
  error = null,
  onConfirm,
  children,
  fieldsValid = true,
  reasonMinLength = 1,
  reasonLabel,
}: ConfirmDialogProps) {
  const [reason, setReason] = useState("");
  const [typed, setTyped] = useState("");
  const baseId = useId();
  const titleId = `${baseId}-title`;
  const descId = `${baseId}-desc`;
  const reasonId = `${baseId}-reason`;
  const phraseId = `${baseId}-phrase`;
  const dialogRef = useRef<HTMLDivElement>(null);

  // A new opening starts empty (a reason typed for an earlier attempt never
  // carries over). Adjusted during render, as React recommends for props.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setReason("");
      setTyped("");
    }
  }

  // Focus moves into the dialog, stays there, and returns to the button that opened it.
  useModalFocus(open, dialogRef, () => close());

  if (!open || typeof document === "undefined") return null;

  const reasonOk = !requireReason || reason.trim().length >= reasonMinLength;
  const phraseOk = !confirmPhrase || typed.trim() === confirmPhrase;
  const canConfirm = !pending && reasonOk && phraseOk && fieldsValid;

  function close() {
    if (pending) return;
    setReason("");
    setTyped("");
    onOpenChange(false);
  }

  return createPortal(
    <div
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        tabIndex={-1}
        className="bg-background w-full max-w-md rounded-lg border p-5 shadow-lg"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            {tone === "danger" ? (
              <AlertTriangle
                aria-hidden="true"
                className="text-danger mt-0.5 h-5 w-5 shrink-0"
              />
            ) : null}
            <h2 id={titleId} className="text-lg leading-snug font-semibold">
              {title}
            </h2>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={close}
            disabled={pending}
            aria-label="Close dialog"
            className="-mt-1 -mr-1 h-8 w-8 shrink-0"
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </Button>
        </div>

        <div id={descId} className="mt-3 space-y-2 text-sm">
          <div className="bg-muted rounded-md px-3 py-2">
            <span className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
              Target
            </span>
            <p className="mt-0.5 font-medium break-words">{target}</p>
          </div>
          <p className="text-muted-foreground">{effect}</p>
        </div>

        <form
          className="mt-4 flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (!canConfirm) return;
            void onConfirm(reason.trim());
          }}
        >
          {children}

          {requireReason ? (
            <ReasonField
              id={reasonId}
              value={reason}
              onChange={setReason}
              disabled={pending}
              {...(reasonLabel ? { label: reasonLabel } : {})}
            />
          ) : null}

          {confirmPhrase ? (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={phraseId}>
                Type{" "}
                <code className="bg-muted rounded px-1 py-0.5 font-mono text-xs">
                  {confirmPhrase}
                </code>{" "}
                to confirm
              </Label>
              <Input
                id={phraseId}
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                placeholder={confirmPhrase}
                autoComplete="off"
                spellCheck={false}
                disabled={pending}
              />
            </div>
          ) : null}

          <FormError message={error} />

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={close}
              disabled={pending}
            >
              {cancelLabel}
            </Button>
            <Button
              type="submit"
              variant={tone === "danger" ? "danger" : "default"}
              disabled={!canConfirm}
            >
              {pending ? "Working…" : confirmLabel}
            </Button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
