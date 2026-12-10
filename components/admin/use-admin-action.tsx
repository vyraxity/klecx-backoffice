"use client";

import { useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { stepUpAction } from "@/app/(console)/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormError } from "@/components/auth/form-message";
import { authMessage } from "@/lib/auth/messages";

type Result<T> =
  { ok: true; value: T } | { ok: false; error: string; message: string };

/**
 * Runs a console server action. When the server answers `step_up_required`,
 * a dialog asks for a code from the authenticator app (guide A3), then the
 * same action is sent again. Render `dialog` once in the component.
 */
export function useAdminAction<T>() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [stepUpOpen, setStepUpOpen] = useState(false);
  const retry = useRef<(() => void) | null>(null);

  function run(call: () => Promise<Result<T>>, onDone?: (value: T) => void) {
    setError(null);
    const attempt = () =>
      startTransition(async () => {
        const res = await call();
        if (res.ok) {
          onDone?.(res.value);
          router.refresh();
          return;
        }
        if (res.error === "step_up_required") {
          retry.current = attempt;
          setStepUpOpen(true);
          return;
        }
        setError(res.message);
      });
    attempt();
  }

  const dialog = (
    <StepUpDialog
      open={stepUpOpen}
      onCancel={() => {
        setStepUpOpen(false);
        retry.current = null;
      }}
      onVerified={() => {
        setStepUpOpen(false);
        retry.current?.();
        retry.current = null;
      }}
    />
  );

  return { run, pending, error, setError, dialog };
}

function StepUpDialog({
  open,
  onCancel,
  onVerified,
}: {
  open: boolean;
  onCancel: () => void;
  onVerified: () => void;
}) {
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  if (!open || typeof document === "undefined") return null;
  // A portal: the dialog's form must never sit inside the form that opened it
  // (nested forms submit both).
  return createPortal(
    <div
      role="presentation"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="step-up-title"
        className="bg-background w-full max-w-sm rounded-lg border p-5 shadow-lg"
        onKeyDown={(e) => {
          if (e.key === "Escape") onCancel();
        }}
      >
        <h2 id="step-up-title" className="text-lg font-semibold">
          Confirm it&apos;s you
        </h2>
        <p className="text-muted-foreground mt-1 text-sm">
          This action needs a fresh code from your authenticator app. It covers
          the next 5 minutes.
        </p>
        <form
          className="mt-4 flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setError(null);
            startTransition(async () => {
              const res = await stepUpAction(code);
              if (res.ok) {
                setCode("");
                onVerified();
              } else {
                setError(
                  authMessage(
                    res.error === "two_factor_missing"
                      ? "unexpected"
                      : res.error
                  )
                );
              }
            });
          }}
        >
          <Label htmlFor="step-up-code">Code</Label>
          <Input
            id="step-up-code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            autoFocus
            required
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9 ]{6,7}"
            maxLength={7}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "step-up-error" : undefined}
          />
          <FormError id="step-up-error" message={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onCancel}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? "Checking…" : "Confirm"}
            </Button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
