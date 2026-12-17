import type { Metadata } from "next";
import Link from "next/link";
import { actorFor, requirePermission } from "@/server/authz/permissions";
import { listAdjustments } from "@/server/services/credits";
import { personPath } from "@/lib/routes/people";
import {
  CREDIT_CATEGORIES,
  CREDIT_CATEGORY_LABELS,
  type CreditCategory,
} from "@/lib/schemas/klecx/credits";
import { Credits, DateTime, EmptyState, PageHeader } from "@/components/shared";

export const metadata: Metadata = { title: "Credit adjustments" };

/**
 * Billing → **Adjustments** (guide Step 5.2, `credits.read`): every credit
 * adjustment made from the backoffice, by whom and why (this app's audit
 * log, `user.credits_adjusted`), and monthly totals per category (UTC months,
 * last 12). Approved ones carry their approval id.
 */
export default async function AdjustmentsPage({
  searchParams,
}: {
  searchParams: Promise<{ cursor?: string }>;
}) {
  const { access } = await requirePermission("credits.read");
  const { cursor } = await searchParams;
  const actor = await actorFor();
  const { items, nextCursor, months } = await listAdjustments(actor, {
    cursor,
  });
  // The person page's layout needs users.read or costs.accounts.
  const canOpen =
    access.permissions.has("users.read") ||
    access.permissions.has("costs.accounts");

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        title="Credit adjustments"
        description="Credits added or removed by staff, with the category and reason. Adjustments above a staff member's limit (always above 5,000 credits) ran only after a second person approved them."
      />

      <section aria-labelledby="months-heading" className="flex flex-col gap-2">
        <h2 id="months-heading" className="font-medium">
          Monthly totals per category
        </h2>
        {months.length === 0 ? (
          <EmptyState title="No adjustments in the last 12 months" />
        ) : (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <caption className="sr-only">
                Net credits per category and month (added minus removed), UTC
              </caption>
              <thead className="bg-muted/50">
                <tr>
                  <th scope="col" className="px-3 py-2 text-start font-medium">
                    Month
                  </th>
                  {CREDIT_CATEGORIES.map((c) => (
                    <th
                      key={c}
                      scope="col"
                      className="px-3 py-2 text-end font-medium"
                    >
                      {CREDIT_CATEGORY_LABELS[c]}
                    </th>
                  ))}
                  <th scope="col" className="px-3 py-2 text-end font-medium">
                    Added
                  </th>
                  <th scope="col" className="px-3 py-2 text-end font-medium">
                    Removed
                  </th>
                  <th scope="col" className="px-3 py-2 text-end font-medium">
                    Count
                  </th>
                </tr>
              </thead>
              <tbody>
                {months.map((m) => (
                  <tr key={m.month} className="border-t">
                    <th
                      scope="row"
                      className="px-3 py-2 text-start font-normal tabular-nums"
                    >
                      {m.month}
                    </th>
                    {CREDIT_CATEGORIES.map((c) => (
                      <td key={c} className="px-3 py-2 text-end tabular-nums">
                        {m.byCategory[c] ? (
                          <Credits
                            amount={m.byCategory[c].net}
                            signed
                            showUnit={false}
                          />
                        ) : (
                          "—"
                        )}
                      </td>
                    ))}
                    <td className="px-3 py-2 text-end tabular-nums">
                      <Credits amount={m.total.added} showUnit={false} />
                    </td>
                    <td className="px-3 py-2 text-end tabular-nums">
                      <Credits amount={m.total.removed} showUnit={false} />
                    </td>
                    <td className="px-3 py-2 text-end tabular-nums">
                      {m.total.count}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="list-heading" className="flex flex-col gap-2">
        <h2 id="list-heading" className="font-medium">
          Every adjustment
        </h2>
        {items.length === 0 ? (
          <EmptyState
            title="No adjustments yet"
            description="Adjust credits from a person's Credits tab."
          />
        ) : (
          <>
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full text-sm">
                <caption className="sr-only">Newest first</caption>
                <thead className="bg-muted/50">
                  <tr>
                    <th
                      scope="col"
                      className="px-3 py-2 text-start font-medium"
                    >
                      When
                    </th>
                    <th
                      scope="col"
                      className="px-3 py-2 text-start font-medium"
                    >
                      Person (Klecx id)
                    </th>
                    <th scope="col" className="px-3 py-2 text-end font-medium">
                      Credits
                    </th>
                    <th
                      scope="col"
                      className="px-3 py-2 text-start font-medium"
                    >
                      Category
                    </th>
                    <th
                      scope="col"
                      className="px-3 py-2 text-start font-medium"
                    >
                      By
                    </th>
                    <th
                      scope="col"
                      className="px-3 py-2 text-start font-medium"
                    >
                      Reason
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((r) => (
                    <tr key={r.id} className="border-t align-top">
                      <td className="px-3 py-2">
                        <DateTime value={r.at} />
                      </td>
                      <td className="px-3 py-2 font-mono text-xs">
                        {canOpen ? (
                          <Link
                            href={personPath(r.userId, "credits")}
                            className="underline-offset-4 hover:underline"
                          >
                            {r.userId}
                          </Link>
                        ) : (
                          r.userId
                        )}
                      </td>
                      <td className="px-3 py-2 text-end tabular-nums">
                        <Credits
                          amount={r.delta}
                          signed
                          colorize
                          showUnit={false}
                        />
                      </td>
                      <td className="px-3 py-2">
                        {CREDIT_CATEGORY_LABELS[r.category as CreditCategory] ??
                          r.category}
                      </td>
                      <td className="px-3 py-2">
                        {r.admin.name}
                        {r.approvalId ? (
                          <span className="text-muted-foreground block text-xs">
                            approved request
                          </span>
                        ) : null}
                      </td>
                      <td className="px-3 py-2 break-words">
                        {r.reason ?? "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex gap-4 text-sm">
              {cursor ? (
                <Link
                  href="/billing/adjustments"
                  className="underline-offset-4 hover:underline"
                >
                  Newest
                </Link>
              ) : null}
              {nextCursor ? (
                <Link
                  href={`/billing/adjustments?cursor=${nextCursor}`}
                  className="underline-offset-4 hover:underline"
                >
                  Next page
                </Link>
              ) : null}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
