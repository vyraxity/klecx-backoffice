import { hasPermission } from "@/server/authz/permissions";
import { RecoveryForms } from "@/components/people/recovery-forms";
import type { OverviewPanelProps } from "./types";

/**
 * Recovery (guide Step 4.3, Klecx `ADMIN_CONSOLE.md` §15): for a person who
 * lost their inbox or their only sign-in method. A checklist of what support
 * must verify comes first; then change the email, remove a sign-in method or
 * send a set-password link (`users.security`, step-up on each). Shown only
 * with `users.security`.
 */
export function RecoveryPanel({ userId, person, actor }: OverviewPanelProps) {
  if (!hasPermission(actor.access, "users.security")) return null;
  const targetLabel = person.profile.emailMasked
    ? `Account ${userId}`
    : `${person.profile.email} (${userId})`;
  return (
    <section
      aria-labelledby="recovery-heading"
      className="bg-card rounded-lg border p-4"
    >
      <h2 id="recovery-heading" className="mb-1 font-medium">
        Recovery
      </h2>
      <p className="text-muted-foreground mb-4 text-sm">
        For someone who lost access to their email inbox or their only way to
        sign in. Every action asks for your authenticator code and is recorded
        in both audit logs.
      </p>
      <RecoveryForms
        userId={userId}
        targetLabel={targetLabel}
        methods={person.signInMethods}
        deleted={person.state.deletedAt !== null}
      />
    </section>
  );
}
