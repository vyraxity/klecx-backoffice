import type { Metadata } from "next";
import Link from "next/link";
import { findPasswordLink } from "@/server/services/password-links";
import { SetPasswordForm } from "@/components/auth/set-password-form";
import { AUTH_MESSAGES } from "@/lib/auth/messages";

export const metadata: Metadata = { title: "Set a new password" };

/** A password link sent from Admins (or by `scripts/password-link.mjs`): `server/services/password-links.ts`. */
export default async function SetPasswordPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const link = await findPasswordLink(token);
  if (!link) {
    return (
      <>
        <h1 className="text-xl font-semibold">Link not valid</h1>
        <p className="mt-2 text-sm text-muted-foreground">{AUTH_MESSAGES.invalid_password_link}</p>
        <Link href="/sign-in" className="mt-4 inline-block text-sm underline underline-offset-4">
          Go to sign-in
        </Link>
      </>
    );
  }
  return (
    <>
      <h1 className="text-xl font-semibold">Set a new password</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        For <strong className="text-foreground">{link.email}</strong>. You&apos;ll be signed out everywhere, then sign
        in with the new password and your authenticator code.
      </p>
      <SetPasswordForm token={token} email={link.email} />
    </>
  );
}
