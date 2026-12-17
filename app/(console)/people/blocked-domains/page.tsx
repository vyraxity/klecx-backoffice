import type { Metadata } from "next";
import { requirePermission } from "@/server/authz/permissions";
import { klecxResult } from "@/server/klecx/page-result";
import { listBlockedDomains } from "@/server/services/blocked-domains";
import { loadActor } from "@/app/(console)/people/[userId]/load";
import { DateTime, EmptyState, PageHeader } from "@/components/shared";
import { KlecxErrorBox } from "@/components/people/klecx-error";
import { BlockedDomainsTester } from "@/components/people/blocked-domains-tester";
import { AddBlockedDomainButton } from "@/components/people/add-blocked-domain-button";
import { RemoveBlockedDomainButton } from "@/components/people/remove-blocked-domain-button";

export const metadata: Metadata = { title: "Blocked domains" };

/**
 * People → Blocked domains (guide Step 4.7, `ADMIN_CONSOLE.md` §10,
 * `signups.manage`): manage the runtime list of email domains refused at
 * sign-up (and email change) alongside Klecx's built-in throwaway-inbox list.
 * Changes take effect on Klecx within 60 seconds; a table outage on Klecx
 * falls back to the built-in list so legitimate sign-ups are never blocked.
 */
export default async function BlockedDomainsPage() {
  await requirePermission("signups.manage");
  const result = await klecxResult(async () =>
    listBlockedDomains(await loadActor())
  );
  const items = result.data?.items ?? [];
  const builtIn = result.data?.builtIn ?? [];

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        title="Blocked domains"
        breadcrumbs={[
          { label: "People", href: "/people" },
          { label: "Blocked domains" },
        ]}
        description="Email domains refused at sign-up and email change (including subdomains). Changes take effect in Klecx within 60 seconds alongside the built-in throwaway-inbox list."
        actions={result.error ? undefined : <AddBlockedDomainButton />}
      />

      {result.error ? (
        <KlecxErrorBox error={result.error} />
      ) : (
        <>
          <BlockedDomainsTester
            adminDomains={items.map((i) => i.domain)}
            builtInDomains={builtIn}
          />

          <section aria-labelledby="admin-blocked-heading" className="mb-6">
            <h2
              id="admin-blocked-heading"
              className="mb-3 text-sm font-medium"
            >
              Admin-blocked domains ({items.length})
            </h2>
            {items.length === 0 ? (
              <EmptyState
                title="No custom blocked domains"
                description="Add a domain here when you see a new throwaway inbox or abusive sign-up domain. Built-in throwaway domains below are always blocked."
              />
            ) : (
              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full text-sm">
                  <caption className="sr-only">
                    Admin-blocked sign-up email domains
                  </caption>
                  <thead className="bg-muted/50 text-start">
                    <tr>
                      <th
                        scope="col"
                        className="px-3 py-2 text-start font-medium"
                      >
                        Domain
                      </th>
                      <th
                        scope="col"
                        className="px-3 py-2 text-start font-medium"
                      >
                        Reason
                      </th>
                      <th
                        scope="col"
                        className="px-3 py-2 text-start font-medium"
                      >
                        Added by
                      </th>
                      <th
                        scope="col"
                        className="px-3 py-2 text-start font-medium"
                      >
                        Added
                      </th>
                      <th
                        scope="col"
                        className="px-3 py-2 text-end font-medium"
                      >
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((item) => (
                      <tr key={item.domain} className="border-t align-top">
                        <td className="px-3 py-2">
                          <code className="bg-muted rounded px-1.5 py-0.5 font-mono text-xs">
                            {item.domain}
                          </code>
                        </td>
                        <td className="max-w-md px-3 py-2">{item.reason}</td>
                        <td className="text-muted-foreground px-3 py-2 text-xs">
                          {item.addedByName ? (
                            <span>
                              {item.addedByName}
                              {item.addedByEmail
                                ? ` (${item.addedByEmail})`
                                : ""}
                            </span>
                          ) : item.addedByAdminId ? (
                            <span className="font-mono">
                              {item.addedByAdminId}
                            </span>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          <DateTime value={item.createdAt} format="date" />
                        </td>
                        <td className="px-3 py-2 text-end">
                          <RemoveBlockedDomainButton domain={item.domain} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <details className="bg-card rounded-lg border p-4">
            <summary className="cursor-pointer text-sm font-medium">
              Built-in blocked domains ({builtIn.length})
            </summary>
            <p className="text-muted-foreground mt-2 text-xs">
              Always blocked in Klecx&apos;s code (including when the database
              table is unavailable). They cannot be removed from here.
            </p>
            <ul className="mt-3 flex flex-wrap gap-1.5">
              {builtIn.map((d) => (
                <li key={d}>
                  <code className="bg-muted rounded px-1.5 py-0.5 font-mono text-xs">
                    {d}
                  </code>
                </li>
              ))}
            </ul>
          </details>
        </>
      )}
    </div>
  );
}
