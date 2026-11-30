"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { confirmSetupAction, startSetupAction } from "@/app/(auth)/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormError } from "@/components/auth/form-message";
import { QrCode } from "@/components/auth/qr-code";
import { authMessage } from "@/lib/auth/messages";

type Setup = { totpUri: string; manualKey: string; backupCodes: string[] };
type Step = { name: "password" } | { name: "scan"; setup: Setup } | { name: "confirm"; setup: Setup };

/**
 * Password → QR code (or the key by hand) → the 10 backup codes, saved →
 * the first code from the app, which turns two-factor on and opens the console.
 *
 * The backup codes come before the code on purpose: turning two-factor on
 * replaces the session, so the page can't stay open afterwards to show them.
 * They work once two-factor is on.
 */
export function TwoFactorSetup({ email, alreadyEnabled }: { email: string; alreadyEnabled: boolean }) {
  const router = useRouter();
  const [step, setStep] = useState<Step>({ name: "password" });
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [saved, setSaved] = useState(false);

  if (alreadyEnabled) {
    return (
      <div className="mt-6 flex flex-col gap-4">
        <p className="text-sm">Two-factor is already on for this account.</p>
        <Button type="button" onClick={() => router.replace("/")}>
          Continue to the backoffice
        </Button>
      </div>
    );
  }

  if (step.name === "password") {
    return (
      <form
        className="mt-6 flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          const password = String(new FormData(e.currentTarget).get("password") ?? "");
          startTransition(async () => {
            const res = await startSetupAction(password);
            if (res.ok) {
              setError(null);
              setStep({ name: "scan", setup: res });
            } else setError(res.error);
          });
        }}
      >
        {/* Lets password managers attach the password to the right account. */}
        <input type="hidden" name="username" autoComplete="username" value={email} />
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="password">Your password</Label>
          <Input id="password" name="password" type="password" autoComplete="current-password" required autoFocus />
        </div>
        <FormError message={authMessage(error)} />
        <Button type="submit" disabled={pending}>
          {pending ? "Checking…" : "Continue"}
        </Button>
      </form>
    );
  }

  const { setup } = step;

  if (step.name === "scan") {
    return (
      <div className="mt-6 flex flex-col gap-4">
        <p className="text-sm font-medium">Step 1 of 3 · Scan this code with your authenticator app</p>
        <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center">
          <QrCode value={setup.totpUri} label="QR code for your authenticator app" size={168} />
          <div className="flex min-w-0 flex-col gap-1">
            <span className="text-xs text-muted-foreground">Can&apos;t scan it? Enter this key:</span>
            <code className="rounded-md bg-muted px-2 py-1 font-mono text-xs break-all">{setup.manualKey}</code>
          </div>
        </div>
        <Button type="button" onClick={() => setStep({ name: "confirm", setup })}>
          I&apos;ve added it
        </Button>
      </div>
    );
  }

  const text = setup.backupCodes.join("\n");
  return (
    <form
      className="mt-6 flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        const code = String(new FormData(e.currentTarget).get("code") ?? "");
        startTransition(async () => {
          // Redirects to the console on success.
          const res = await confirmSetupAction(code);
          if (res && !res.ok) setError(res.error);
        });
      }}
    >
      <p className="text-sm font-medium">Step 2 of 3 · Save your backup codes</p>
      <p className="text-sm text-muted-foreground">
        Each one signs you in once if you lose your phone. Keep them somewhere safe, such as your password manager.
        <strong className="text-foreground"> They won&apos;t be shown again.</strong>
      </p>
      <ul className="grid grid-cols-2 gap-2 rounded-md bg-muted p-3 font-mono text-sm" aria-label="Backup codes">
        {setup.backupCodes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => navigator.clipboard?.writeText(text)}>
          Copy
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            const url = URL.createObjectURL(new Blob([text + "\n"], { type: "text/plain" }));
            const a = Object.assign(document.createElement("a"), {
              href: url,
              download: "klecx-backoffice-backup-codes.txt",
            });
            a.click();
            URL.revokeObjectURL(url);
          }}
        >
          Download
        </Button>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
        I saved my backup codes
      </label>

      <p className="mt-2 text-sm font-medium">Step 3 of 3 · Enter the 6-digit code your app shows</p>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="code">Code</Label>
        <Input
          id="code"
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9 ]{6,7}"
          maxLength={7}
          required
          aria-invalid={error ? true : undefined}
        />
      </div>
      <FormError message={authMessage(error)} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending || !saved}>
          {pending ? "Checking…" : "Turn on two-factor"}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setStep({ name: "scan", setup })}>
          Back
        </Button>
      </div>
    </form>
  );
}
