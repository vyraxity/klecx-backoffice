import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import {
  actorFromSession,
  requirePermission,
} from "@/server/authz/permissions";
import { getVendorOverview } from "@/server/services/pnl";
import { ErrorState, Money, PageHeader } from "@/components/shared";
import { BasisBadge, formatFactor } from "@/components/costs/basis-badge";
import { CostEntryForm } from "@/components/costs/cost-entry-form";
import { addMonths, isMonth, monthLabel, monthOf } from "@/lib/costs/months";
import { VENDOR_KEYS, VENDOR_NAMES } from "@/lib/costs/vendors";
import type { VendorMonth } from "@/lib/costs/pnl";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Vendors & invoices" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * Costs → Vendors & invoices (guide Step 3.4, `costs.manage`): per vendor and
 * month, the estimate, the invoices entered, recurring costs, the amount the
 * P&L uses and the calibration factor (invoice ÷ estimate).
 */
export default async function VendorsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const { admin } = await requirePermission("costs.manage");
  const actor = await actorFromSession(admin, await headers());
  const sp = await searchParams;
  const report = await getVendorOverview(actor);
  const wanted =
    typeof sp.month === "string" && isMonth(sp.month) ? sp.month : null;
  const selected =
    report.months.find((m) => m.month === wanted) ?? report.months[0]!;
  const lines: VendorMonth[] = VENDOR_KEYS.map((k) =>
    k === "ai_provider"
      ? selected.ai
      : k === "creem_fees"
        ? selected.feesVendor
        : selected.others.find((o) => o.vendor === k)!
  );
  // The latest factor of each vendor (newest month that has one).
  const latest = new Map(
    VENDOR_KEYS.map((k) => {
      for (const m of report.months) {
        const l =
          k === "ai_provider"
            ? m.ai
            : k === "creem_fees"
              ? m.feesVendor
              : m.others.find((o) => o.vendor === k)!;
        if (l.factor) return [k, l.factor] as const;
      }
      return [k, null] as const;
    })
  );

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        title="Vendors & invoices"
        description="Enter each vendor's invoice when it arrives, and fixed monthly costs as recurring entries. The calibration factor (invoice ÷ estimate) shows how far the estimates were off."
        actions={
          <Link
            href="/costs/settings"
            className="bg-card hover:bg-muted inline-flex h-10 items-center rounded-md border px-4 text-sm font-medium"
          >
            Cost settings
          </Link>
        }
      />

      {report.klecxError ? (
        <ErrorState
          className="mb-6"
          title="Klecx's estimates are missing"
          message={`${report.klecxError.message} The AI and payment-fee estimates need them.`}
          requestId={
            "requestId" in report.klecxError
              ? report.klecxError.requestId
              : null
          }
        />
      ) : null}

      <nav aria-label="Month" className="mb-3 flex flex-wrap gap-1.5">
        {report.months.map((m) => (
          <Link
            key={m.month}
            href={`/costs/vendors?month=${m.month}`}
            aria-current={m.month === selected.month ? "page" : undefined}
            className={cn(
              "rounded-md border px-2.5 py-1 text-xs",
              m.month === selected.month
                ? "bg-primary text-primary-foreground border-primary"
                : "bg-card hover:bg-muted"
            )}
          >
            {m.month}
          </Link>
        ))}
      </nav>

      <div className="bg-card mb-8 overflow-x-auto rounded-lg border">
        <table className="w-full border-collapse text-sm">
          <caption className="sr-only">
            Vendors in {monthLabel(selected.month)}
          </caption>
          <thead className="text-muted-foreground bg-muted/40 border-b">
            <tr>
              {[
                "Vendor",
                "Estimated",
                "Invoiced",
                "Recurring",
                "In the P&L",
                "Factor this month",
                "Latest factor",
                "Budget",
              ].map((c, i) => (
                <th
                  key={c}
                  scope="col"
                  className={cn(
                    "px-3 py-2.5 text-xs font-medium",
                    i === 0 ? "text-start" : "text-end"
                  )}
                >
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => {
              const budget = selected.budgets[l.vendor] ?? null;
              const over =
                budget !== null && l.amount !== null && l.amount > budget;
              return (
                <tr
                  key={l.vendor}
                  className="hover:bg-muted/30 border-b last:border-0"
                >
                  <th scope="row" className="px-3 py-2 text-start font-normal">
                    <Link
                      href={`/costs/vendors/${l.vendor}`}
                      className="font-medium underline-offset-4 hover:underline"
                    >
                      {VENDOR_NAMES[l.vendor]}
                    </Link>
                  </th>
                  <td className="px-3 py-2 text-end">
                    <Money microUsd={l.estimate} />
                  </td>
                  <td className="px-3 py-2 text-end">
                    <Money microUsd={l.invoiced} />
                  </td>
                  <td className="px-3 py-2 text-end">
                    <Money microUsd={l.recurring} />
                  </td>
                  <td className="px-3 py-2 text-end">
                    <div className="flex items-center justify-end gap-2">
                      <BasisBadge line={l} />
                      <Money microUsd={l.amount} />
                    </div>
                  </td>
                  <td
                    className="px-3 py-2 text-end tabular-nums"
                    title="Invoiced ÷ estimated, this month"
                  >
                    {formatFactor(l.factor)}
                  </td>
                  <td
                    className="px-3 py-2 text-end tabular-nums"
                    title={
                      latest.get(l.vendor)
                        ? `From ${monthLabel(latest.get(l.vendor)!.month)}`
                        : undefined
                    }
                  >
                    {formatFactor(latest.get(l.vendor) ?? null)}
                  </td>
                  <td
                    className={cn(
                      "px-3 py-2 text-end",
                      over && "text-danger font-medium"
                    )}
                  >
                    <Money microUsd={budget} />
                    {over ? <span className="ms-1 text-xs">over</span> : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <section
        aria-labelledby="add-heading"
        className="bg-card rounded-lg border p-4 sm:p-5"
      >
        <h2 id="add-heading" className="mb-1 text-base font-semibold">
          Add an invoice or a cost
        </h2>
        <p className="text-muted-foreground mb-4 text-sm">
          Amounts are in USD. For an invoice in another currency, also give its
          currency and amount as issued.
        </p>
        <CostEntryForm defaultMonth={addMonths(monthOf(new Date()), -1)} />
      </section>
    </div>
  );
}
