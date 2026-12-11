import { DateTime, StatusBadge } from "@/components/shared";
import { klecxResult } from "@/server/klecx/page-result";
import { getIpRevealState, getSignInIps } from "@/server/services/people";
import { KlecxErrorBox } from "@/components/people/klecx-error";
import { IpRevealRequest } from "@/components/people/ip-reveal-request";
import type { OverviewPanelProps } from "./types";

/**
 * Sign-in IPs (guide A3, Step 4.1): hidden by default. "Request to see IP
 * addresses" asks the Owner or an Admin; once approved, the requester sees the
 * person's sessions for one hour, then they're hidden again. Each view is
 * audited in both apps. Shown only with `users.ip.request`.
 */
export async function IpPanel({ userId, actor }: OverviewPanelProps) {
  const state = await getIpRevealState(actor, userId);
  if (!state) return null;
  const shown = state.active
    ? await klecxResult(() => getSignInIps(actor, userId))
    : null;

  return (
    <section
      aria-labelledby="ips-heading"
      className="bg-card rounded-lg border p-4"
    >
      <h2 id="ips-heading" className="mb-1 font-medium">
        Sign-in IP addresses
      </h2>
      {shown?.data ? (
        <>
          <p className="text-muted-foreground mb-3 text-sm">
            Approved request {shown.data.ips.approvalId}. Visible to you until{" "}
            <DateTime value={shown.data.validUntil} format="time" />; reload the
            page after that and they are hidden again.
          </p>
          {shown.data.ips.items.length === 0 ? (
            <p className="text-sm">No sessions stored.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <caption className="sr-only">
                  Sessions with IP address and browser, newest first
                </caption>
                <thead className="text-left">
                  <tr>
                    <th scope="col" className="py-1 pr-3 font-medium">
                      IP address
                    </th>
                    <th scope="col" className="py-1 pr-3 font-medium">
                      Browser
                    </th>
                    <th scope="col" className="py-1 pr-3 font-medium">
                      Country
                    </th>
                    <th scope="col" className="py-1 pr-3 font-medium">
                      Signed in
                    </th>
                    <th scope="col" className="py-1 pr-3 font-medium">
                      Last active
                    </th>
                    <th scope="col" className="py-1 font-medium">
                      State
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {shown.data.ips.items.map((s, i) => (
                    <tr key={i} className="border-t align-top">
                      <td className="py-1 pr-3 font-mono text-xs">
                        {s.ipAddress ?? "—"}
                      </td>
                      <td className="max-w-xs py-1 pr-3 text-xs break-words">
                        {s.deviceLabel ?? s.userAgent ?? "—"}
                      </td>
                      <td className="py-1 pr-3">{s.country ?? "—"}</td>
                      <td className="py-1 pr-3">
                        <DateTime value={s.createdAt} />
                      </td>
                      <td className="py-1 pr-3">
                        <DateTime value={s.lastActiveAt} />
                      </td>
                      <td className="py-1">
                        {s.active ? (
                          <StatusBadge tone="success">Active</StatusBadge>
                        ) : (
                          "Expired"
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : shown?.error ? (
        <KlecxErrorBox error={shown.error} />
      ) : state.pending ? (
        <p className="text-sm">
          <StatusBadge tone="warning">Waiting for approval</StatusBadge> You
          asked on <DateTime value={state.pending.createdAt} />. The Owner or an
          Admin decides in Approvals; the request expires{" "}
          <DateTime value={state.pending.expiresAt} />.
        </p>
      ) : (
        <IpRevealRequest userId={userId} />
      )}
    </section>
  );
}
