import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAdminSession } from "@/server/auth/session";
import { SignInForm } from "@/components/auth/sign-in-form";

export const metadata: Metadata = { title: "Sign in" };

const NOTICES: Record<string, string> = {
  expired: "Your session ended. Sign in again.",
  disabled: "You were signed out.",
  signed_out: "You're signed out.",
  password_changed: "Your password was changed. Sign in with it and your authenticator code.",
};

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ reason?: string }> }) {
  const s = await getAdminSession();
  if (s.state === "ok") redirect("/");
  if (s.state === "needs_two_factor") redirect("/setup-two-factor");
  const { reason } = await searchParams;
  return (
    <>
      <h1 className="text-xl font-semibold">Sign in</h1>
      <p className="mt-1 text-sm text-muted-foreground">Staff only. Accounts are created by invitation.</p>
      {reason && NOTICES[reason] ? (
        <p role="status" className="mt-4 rounded-md bg-muted px-3 py-2 text-sm">
          {NOTICES[reason]}
        </p>
      ) : null}
      <SignInForm />
    </>
  );
}
