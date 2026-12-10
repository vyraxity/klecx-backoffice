import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/server/authz/permissions";
import { listAdmins } from "@/server/services/admins";
import { pendingOwnershipTransfer } from "@/server/services/ownership";
import { PageTitle, StatusPill } from "@/components/admin/page-header";
import { OwnershipOfferBanner } from "@/components/admin/ownership-offer-banner";
import { Can } from "@/components/permissions/can";
import { formatUtc } from "@/lib/format/date";

export const metadata: Metadata = { title: "Admins" };

const STATUS_TONE = {
  ACTIVE: "good",
  INVITED: "warn",
  DISABLED: "bad",
} as const;

/** Staff accounts (guide Step 1.3): `admins.read` to see, `admins.manage` to change. */
export default async function AdminsPage() {
  const { admin } = await requirePermission("admins.read");
  const [admins, transfer] = await Promise.all([
    listAdmins(),
    pendingOwnershipTransfer(),
  ]);
  return (
    <div className="mx-auto max-w-6xl p-4 sm:p-6">
      <PageTitle
        title="Admins"
        description="Staff accounts of the backoffice. Accounts are never deleted: disable them instead."
        actions={
          <Can permission="admins.manage">
            <Link
              href="/admins/invite"
              className="bg-primary text-primary-foreground hover:bg-primary/90 inline-flex h-10 items-center rounded-md px-4 text-sm font-medium"
            >
              Invite an admin
            </Link>
          </Can>
        }
      />
      {transfer ? (
        <OwnershipOfferBanner
          transferId={transfer.id}
          fromName={transfer.from.name || transfer.from.email}
          toName={transfer.to.name || transfer.to.email}
          expiresAt={formatUtc(transfer.expiresAt)}
          viewer={
            transfer.toId === admin.id
              ? "recipient"
              : transfer.fromId === admin.id
                ? "owner"
                : "other"
          }
        />
      ) : null}
      <div className="bg-card overflow-x-auto rounded-lg border">
        <table className="w-full text-sm">
          <thead className="text-muted-foreground border-b text-start">
            <tr>
              <th className="px-3 py-2 text-start font-medium">Name</th>
              <th className="px-3 py-2 text-start font-medium">Roles</th>
              <th className="px-3 py-2 text-start font-medium">Status</th>
              <th className="px-3 py-2 text-start font-medium">Two-factor</th>
              <th className="px-3 py-2 text-start font-medium">Last sign-in</th>
            </tr>
          </thead>
          <tbody>
            {admins.map((a) => (
              <tr key={a.id} className="border-b last:border-0">
                <td className="px-3 py-2">
                  <Link
                    href={`/admins/${a.id}`}
                    className="font-medium underline-offset-4 hover:underline"
                  >
                    {a.name || a.email}
                  </Link>
                  {a.name ? (
                    <div className="text-muted-foreground text-xs">
                      {a.email}
                    </div>
                  ) : null}
                  {a.id === admin.id ? (
                    <div className="text-muted-foreground text-xs">You</div>
                  ) : null}
                </td>
                <td className="px-3 py-2">
                  {a.roles.map((r) => r.name).join(", ") || "—"}
                </td>
                <td className="px-3 py-2">
                  <StatusPill tone={STATUS_TONE[a.status]}>
                    {a.status.toLowerCase()}
                  </StatusPill>
                  {a.invitation.state === "pending" ? (
                    <div className="text-muted-foreground text-xs">
                      until {formatUtc(a.invitation.expiresAt)}
                    </div>
                  ) : a.invitation.state === "expired" ? (
                    <div className="text-warning text-xs">
                      invitation expired
                    </div>
                  ) : a.status === "INVITED" ? (
                    <div className="text-muted-foreground text-xs">
                      invitation revoked
                    </div>
                  ) : null}
                </td>
                <td className="px-3 py-2">
                  {a.twoFactorEnabled ? "On" : "Not set up"}
                </td>
                <td className="px-3 py-2">{formatUtc(a.lastSignInAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
