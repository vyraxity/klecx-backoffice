"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { verifyCodeAction } from "@/app/(auth)/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormError } from "@/components/auth/form-message";
import { authMessage } from "@/lib/auth/messages";

export function TwoFactorForm() {
  const [kind, setKind] = useState<"totp" | "backup">("totp");
  const [state, action, pending] = useActionState(verifyCodeAction, undefined);
  const error = authMessage(state?.error);
  return (
    <form action={action} className="mt-4 flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        {kind === "totp"
          ? "Enter the 6-digit code from your authenticator app."
          : "Enter one of your backup codes. Each one works once."}
      </p>
      <input type="hidden" name="kind" value={kind} />
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="code">{kind === "totp" ? "Code" : "Backup code"}</Label>
        <Input
          key={kind}
          id="code"
          name="code"
          required
          autoFocus
          autoComplete="one-time-code"
          {...(kind === "totp" ? { inputMode: "numeric" as const, pattern: "[0-9 ]{6,7}", maxLength: 7 } : { maxLength: 64 })}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "code-error" : undefined}
        />
      </div>
      <div className="flex flex-col gap-1">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="rememberDevice" aria-describedby="remember-device-hint" />
          Remember this device for 7 days
        </label>
        <p id="remember-device-hint" className="text-xs text-muted-foreground">
          You&apos;ll still enter your password. Only tick this on a device you alone use.
        </p>
      </div>
      <FormError id="code-error" message={error} />
      {state?.error === "challenge_expired" ? (
        <Link href="/sign-in" className="text-sm underline underline-offset-4">
          Back to sign-in
        </Link>
      ) : null}
      <Button type="submit" disabled={pending}>
        {pending ? "Checking…" : "Sign in"}
      </Button>
      <Button type="button" variant="link" size="inline" className="self-start" onClick={() => setKind(kind === "totp" ? "backup" : "totp")}>
        {kind === "totp" ? "Use a backup code instead" : "Use the authenticator app instead"}
      </Button>
    </form>
  );
}
