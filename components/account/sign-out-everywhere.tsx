"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { signOutEverywhereAction } from "@/app/(console)/account/actions";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";

/** Ends every active session of the signed-in admin (guide A3). */
export function SignOutEverywhereButton({
  email,
  sessionCount,
}: {
  email: string;
  sessionCount: number;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <>
      <Button
        type="button"
        variant="outline"
        className="text-danger"
        onClick={() => {
          setError(null);
          setOpen(true);
        }}
      >
        Sign out everywhere
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Sign out everywhere"
        target={`${email} (${sessionCount} active ${sessionCount === 1 ? "session" : "sessions"})`}
        effect="Ends every active session on all devices immediately, including this browser, and forgets every remembered device. You will need your password and authenticator app to sign back in."
        requireReason={false}
        confirmLabel="Sign out everywhere"
        tone="danger"
        pending={pending}
        error={error}
        onConfirm={() => {
          setError(null);
          startTransition(async () => {
            const res = await signOutEverywhereAction(
              "Signed out on all devices"
            );
            if (res.ok) {
              setOpen(false);
              router.replace("/sign-in?reason=signed_out");
              router.refresh();
              return;
            }
            setError(res.message);
          });
        }}
      />
    </>
  );
}
