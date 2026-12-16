import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePermission } from "@/server/authz/permissions";
import { getOwnAccount } from "@/server/services/account";
import {
  Credits,
  DateTime,
  EmptyState,
  KeyValue,
  PageHeader,
  StatusBadge,
} from "@/components/shared";
import { SignOutEverywhereButton } from "@/components/account/sign-out-everywhere";
import {
  SESSION_IDLE_SECONDS,
  SESSION_MAX_AGE_SECONDS,
  STEP_UP_WINDOW_SECONDS,
} from "@/lib/auth/policy";

const SESSION_IDLE_MINUTES = Math.round(SESSION_IDLE_SECONDS / 60);
const SESSION_MAX_HOURS = Math.round(SESSION_MAX_AGE_SECONDS / 3600);
const STEP_UP_WINDOW_MINUTES = Math.round(STEP_UP_WINDOW_SECONDS / 60);

export const metadata: Metadata = { title: "Your account" };

function summarizeUserAgent(ua: string | null): string {
  if (!ua) return "Unknown device";
  const cleaned = ua.trim();
  if (cleaned.length <= 80) return cleaned;
  return `${cleaned.slice(0, 77)}…`;
}

/**
 * Signed-in staff member's own account page (linked from the top bar's admin
 * menu: profile, two-factor, sessions, and "Sign out everywhere" per guide A3).
 */
export default async function AccountPage() {
  const { admin, access } = await requirePermission(null);
  const summary = await getOwnAccount(admin.id, admin.sessionId);
  if (!summary) notFound();

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        title="Your account"
        description="Your staff profile, two-factor authentication status, and active sessions."
      />

      <section id="profile" className="scroll-mt-20">
        <KeyValue
          title="Profile"
          columns={3}
          items={[
            { label: "Name", value: summary.name || "—" },
            { label: "Email", value: summary.email },
            {
              label: "Status",
              value: (
                <StatusBadge
                  tone={summary.status === "ACTIVE" ? "success" : "warning"}
                  dot
                >
                  {summary.status.toLowerCase()}
                </StatusBadge>
              ),
            },
            {
              label: "Roles",
              value:
                summary.roles.length > 0
                  ? summary.roles.map((r) => r.name).join(", ")
                  : "—",
            },
            {
              label: "Permissions",
              value: `${access.permissions.size} granted`,
            },
            {
              label: "Credit adjustment limit",
              value:
                access.creditAdjustLimit === null ? (
                  "None"
                ) : (
                  <>
                    <Credits amount={access.creditAdjustLimit} /> per adjustment
                    {access.creditAdjustDailyLimit !== null ? (
                      <>
                        {" "}
                        (<Credits amount={access.creditAdjustDailyLimit} /> per
                        day)
                      </>
                    ) : null}
                  </>
                ),
            },
            {
              label: "Last sign-in",
              value: <DateTime value={summary.lastSignInAt} />,
            },
            {
              label: "Account added",
              value: <DateTime value={summary.createdAt} />,
            },
            {
              label: "Admin ID",
              value: summary.id,
              mono: true,
            },
          ]}
        />
      </section>

      <section id="two-factor" className="scroll-mt-20">
        <KeyValue
          title="Two-factor authentication"
          description={`Two-factor (TOTP) is required on every sign-in, except on a device you chose to remember (for 7 days from the code). High-impact actions also ask for a fresh code every ${STEP_UP_WINDOW_MINUTES} minutes. "Sign out everywhere" forgets remembered devices.`}
          columns={2}
          items={[
            {
              label: "Authenticator app",
              value: summary.twoFactorEnabled ? (
                <StatusBadge tone="success" dot>
                  Enabled
                </StatusBadge>
              ) : (
                <StatusBadge tone="warning" dot>
                  Not set up
                </StatusBadge>
              ),
            },
            {
              label: "Step-up verification",
              value: summary.stepUpActive ? (
                <StatusBadge tone="success">
                  Active (verified within {STEP_UP_WINDOW_MINUTES} min)
                </StatusBadge>
              ) : (
                <StatusBadge tone="neutral">
                  Will prompt on next high-impact action
                </StatusBadge>
              ),
            },
          ]}
        />
      </section>

      <section
        id="sessions"
        className="bg-card scroll-mt-20 space-y-4 rounded-lg border p-4 sm:p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold">Active sessions</h2>
            <p className="text-muted-foreground mt-0.5 text-xs">
              Sessions expire after {SESSION_IDLE_MINUTES} minutes idle or{" "}
              {SESSION_MAX_HOURS} hours from sign-in.
            </p>
          </div>
          <SignOutEverywhereButton
            email={summary.email}
            sessionCount={summary.sessions.length}
          />
        </div>

        {summary.sessions.length === 0 ? (
          <EmptyState title="No active sessions" />
        ) : (
          <div className="overflow-x-auto rounded-md border">
            <table className="w-full border-collapse text-sm">
              <thead className="text-muted-foreground bg-muted/40 border-b">
                <tr>
                  <th
                    scope="col"
                    className="px-3 py-2 text-start text-xs font-medium"
                  >
                    Session
                  </th>
                  <th
                    scope="col"
                    className="px-3 py-2 text-start text-xs font-medium"
                  >
                    Signed in
                  </th>
                  <th
                    scope="col"
                    className="px-3 py-2 text-start text-xs font-medium"
                  >
                    Idle expiry
                  </th>
                </tr>
              </thead>
              <tbody>
                {summary.sessions.map((s) => (
                  <tr key={s.id} className="border-b last:border-0">
                    <td className="px-3 py-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="break-words">
                          {summarizeUserAgent(s.userAgent)}
                        </span>
                        {s.isCurrent ? (
                          <StatusBadge tone="info">Current</StatusBadge>
                        ) : null}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <DateTime value={s.createdAt} />
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <DateTime value={s.expiresAt} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
