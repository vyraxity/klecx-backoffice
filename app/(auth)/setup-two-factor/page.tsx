import type { Metadata } from "next";
import { requireAdmin } from "@/server/auth/session";
import { TwoFactorSetup } from "@/components/auth/two-factor-setup";

export const metadata: Metadata = { title: "Set up two-factor" };

/** The only page an account without two-factor can reach (guide Step 1.2). */
export default async function SetupTwoFactorPage() {
  const admin = await requireAdmin({ allowWithoutTwoFactor: true });
  // No redirect once two-factor is on: turning it on renews the session cookie,
  // which refreshes this page while it is showing the backup codes.
  return (
    <>
      <h1 className="text-xl font-semibold">Set up two-factor sign-in</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Every staff account needs it. You&apos;ll enter a code from an authenticator app (such as 1Password,
        Google Authenticator or Authy) each time you sign in.
      </p>
      <TwoFactorSetup email={admin.email} alreadyEnabled={admin.twoFactorEnabled} />
    </>
  );
}
