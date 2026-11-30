import type { Metadata } from "next";
import Link from "next/link";
import { findOpenInvitation } from "@/server/services/invitations";
import { AcceptInvitationForm } from "@/components/auth/accept-invitation-form";
import { AUTH_MESSAGES } from "@/lib/auth/messages";

export const metadata: Metadata = { title: "Invitation" };

export default async function InvitationPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const invitation = await findOpenInvitation(token);
  if (!invitation) {
    return (
      <>
        <h1 className="text-xl font-semibold">Invitation not valid</h1>
        <p className="mt-2 text-sm text-muted-foreground">{AUTH_MESSAGES.invalid_invitation}</p>
        <Link href="/sign-in" className="mt-4 inline-block text-sm underline underline-offset-4">
          Go to sign-in
        </Link>
      </>
    );
  }
  return (
    <>
      <h1 className="text-xl font-semibold">Join Klecx Backoffice</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Set your name and a password for <strong className="text-foreground">{invitation.email}</strong>. Next,
        you&apos;ll set up two-factor sign-in.
      </p>
      <AcceptInvitationForm token={token} email={invitation.email} />
    </>
  );
}
