import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { headers } from "next/headers";
import {
  actorFromSession,
  requirePermission,
} from "@/server/authz/permissions";
import { getVendorOverview } from "@/server/services/pnl";
import { listCostEntries } from "@/server/services/cost-entries";
import { recentCloudinaryUsage } from "@/server/jobs/cloudinary-usage";
import { cloudinaryUsageConfigured } from "@/server/cloudinary/usage";
import {
  DateTime,
  EmptyState,
  ErrorState,
  Money,
  PageHeader,
  StatusBadge,
} from "@/components/shared";
import { BasisBadge, formatFactor } from "@/components/costs/basis-badge";
import { CostEntryForm } from "@/components/costs/cost-entry-form";
import { BudgetForm } from "@/components/costs/budget-form";
import {
  EndRecurringForm,
  FetchCloudinaryUsageButton,
  RemoveEntryButton,
} from "@/components/costs/entry-actions";
import { addMonths, monthLabel, monthOf } from "@/lib/costs/months";
import { microToUsdInput } from "@/lib/costs/input";
import { formatMicroUsd } from "@/lib/format/money";
import {
  isVendorKey,
  VENDOR_ESTIMATE_HINT,
  VENDOR_NAMES,
} from "@/lib/costs/vendors";
import type { MonthPnl } from "@/lib/costs/pnl";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Vendor" };

const KIND_LABEL = {
  invoice: "Invoice",
  estimate: "Estimate",
  recurring: "Recurring",
} as const;

/** One vendor (Step 3.4, `costs.manage`): estimated vs invoiced per month, its entries, its budget. */
export default async function VendorPage({
  params,
}: {
  params: Promise<{ key: string }>;
}) {
  const { admin } = await requirePermission("costs.manage");
  const { key } = await params;
  if (!isVendorKey(key)) notFound();
  const actor = await actorFromSession(admin, await headers());
  const [report, entries] = await Promise.all([
    getVendorOverview(actor),
    listCostEntries({ vendor: key }),
  ]);
  const lineOf = (m: MonthPnl) =>
    key === "ai_provider"
      ? m.ai
      : key === "creem_fees"
        ? m.feesVendor
        : m.others.find((o) => o.vendor === key)!;
  const thisMonth = monthOf(new Date());
  const currentBudget = report.months[0]?.budgets[key] ?? null;
  const usage = key === "cloudinary" ? await recentCloudinaryUsage(14) : [];

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        title={VENDOR_NAMES[key]}
        description={VENDOR_ESTIMATE_HINT[key]}
        breadcrumbs={[
          { label: "Vendors & invoices", href: "/costs/vendors" },
          { label: VENDOR_NAMES[key] },
        ]}
      />

      {report.klecxError && (key === "ai_provider" || key === "creem_fees") ? (
        <ErrorState
          className="mb-6"
          title="Klecx's estimates are missing"
          message={report.klecxError.message}
          requestId={
            "requestId" in report.klecxError
              ? report.klecxError.requestId
              : null
          }
        />
      ) : null}

      <section aria-labelledby="months-heading" className="mb-8">
        <h2 id="months-heading" className="mb-3 text-base font-semibold">
          Estimated vs invoiced
        </h2>
        <div className="bg-card overflow-x-auto rounded-lg border">
          <table className="w-full border-collapse text-sm">
            <caption className="sr-only">
              {VENDOR_NAMES[key]}: estimated and invoiced, last 12 months
            </caption>
            <thead className="text-muted-foreground bg-muted/40 border-b">
              <tr>
                {[
                  "Month",
                  "Estimated",
                  "Invoiced",
                  "Recurring",
                  "Factor (invoice ÷ estimate)",
                  "Calibrated estimate",
                  "In the P&L",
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
              {report.months.map((m) => {
                const l = lineOf(m);
                return (
                  <tr key={m.month} className="border-b last:border-0">
                    <th
                      scope="row"
                      className="px-3 py-2 text-start font-normal"
                    >
                      {monthLabel(m.month)}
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
                    <td className="px-3 py-2 text-end tabular-nums">
                      {formatFactor(l.factor)}
                    </td>
                    <td
                      className="px-3 py-2 text-end"
                      title={
                        l.calibratedWith
                          ? `Estimate ${formatFactor(l.calibratedWith)} (${monthLabel(l.calibratedWith.month)})`
                          : undefined
                      }
                    >
                      <Money microUsd={l.calibrated} />
                    </td>
                    <td className="px-3 py-2 text-end">
                      <div className="flex items-center justify-end gap-2">
                        <BasisBadge line={l} />
                        <Money microUsd={l.amount} />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="entries-heading" className="mb-8">
        <h2 id="entries-heading" className="mb-3 text-base font-semibold">
          Entries
        </h2>
        {entries.length === 0 ? (
          <EmptyState
            title="No entries yet"
            description="Add the first invoice or recurring cost below."
          />
        ) : (
          <div className="bg-card overflow-x-auto rounded-lg border">
            <table className="w-full border-collapse text-sm">
              <thead className="text-muted-foreground bg-muted/40 border-b">
                <tr>
                  {[
                    "Month",
                    "Kind",
                    "Amount",
                    "As invoiced",
                    "Note",
                    "Added",
                    "",
                  ].map((c, i) => (
                    <th
                      key={i}
                      scope="col"
                      className={cn(
                        "px-3 py-2.5 text-xs font-medium",
                        i === 2 ? "text-end" : "text-start"
                      )}
                    >
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {entries.map((e) => (
                  <tr key={e.id} className="border-b align-top last:border-0">
                    <td className="px-3 py-2 whitespace-nowrap">
                      {e.kind === "recurring"
                        ? `${e.month} → ${e.endMonth ?? "ongoing"}`
                        : e.month}
                    </td>
                    <td className="px-3 py-2">
                      {KIND_LABEL[e.kind]}
                      {e.source === "cloudinary_usage" ? (
                        <StatusBadge className="ms-2">automatic</StatusBadge>
                      ) : null}
                    </td>
                    <td className="px-3 py-2 text-end">
                      <Money microUsd={e.amountMicroUsd} />
                    </td>
                    <td className="px-3 py-2 tabular-nums">
                      {e.currency === "USD"
                        ? "—"
                        : `${e.originalAmount} ${e.currency}`}
                    </td>
                    <td className="text-muted-foreground max-w-xs px-3 py-2 break-words">
                      {e.note ?? ""}
                    </td>
                    <td className="px-3 py-2 text-xs">
                      <DateTime value={e.createdAt} />
                      <div className="text-muted-foreground">
                        {e.source === "cloudinary_usage"
                          ? "daily job"
                          : (e.createdByName ?? "")}
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      {e.source === "manual" ? (
                        <div className="flex flex-wrap justify-end gap-2">
                          {e.kind === "recurring" ? (
                            <EndRecurringForm
                              entryId={e.id}
                              minMonth={
                                e.month > addMonths(thisMonth, -1)
                                  ? e.month
                                  : addMonths(thisMonth, -1)
                              }
                            />
                          ) : null}
                          <RemoveEntryButton
                            entryId={e.id}
                            label={`${VENDOR_NAMES[key]} · ${KIND_LABEL[e.kind]} · ${e.month} · ${formatMicroUsd(e.amountMicroUsd)}`}
                          />
                        </div>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section
        aria-labelledby="add-heading"
        className="bg-card mb-8 rounded-lg border p-4 sm:p-5"
      >
        <h2 id="add-heading" className="mb-4 text-base font-semibold">
          Add an invoice or a cost
        </h2>
        <CostEntryForm vendor={key} defaultMonth={addMonths(thisMonth, -1)} />
      </section>

      <section
        aria-labelledby="budget-heading"
        className="bg-card mb-8 rounded-lg border p-4 sm:p-5"
      >
        <h2 id="budget-heading" className="mb-1 text-base font-semibold">
          Monthly budget
        </h2>
        <p className="text-muted-foreground mb-4 text-sm">
          Now: {currentBudget === null ? "none" : formatMicroUsd(currentBudget)}
          . Vendors & invoices marks a month that goes over it.
        </p>
        <BudgetForm
          vendor={key}
          defaultMonth={thisMonth}
          current={microToUsdInput(currentBudget)}
        />
      </section>

      {key === "cloudinary" ? (
        <section
          aria-labelledby="usage-heading"
          className="bg-card rounded-lg border p-4 sm:p-5"
        >
          <h2 id="usage-heading" className="mb-1 text-base font-semibold">
            Cloudinary usage
          </h2>
          <p className="text-muted-foreground mb-4 text-sm">
            {cloudinaryUsageConfigured()
              ? "Read every day by a scheduled job with a read-only key. The month's estimate is credits used × the price per credit, or storage × $/GB (Cost settings)."
              : "Not configured: set CLOUDINARY_USAGE_CLOUD_NAME, CLOUDINARY_USAGE_API_KEY and CLOUDINARY_USAGE_API_SECRET. Until then, the estimate is Klecx's stored bytes × the storage rate."}
          </p>
          {cloudinaryUsageConfigured() ? <FetchCloudinaryUsageButton /> : null}
          {usage.length ? (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead className="text-muted-foreground border-b">
                  <tr>
                    {[
                      "Day",
                      "Plan",
                      "Credits used",
                      "Storage",
                      "Bandwidth",
                      "Transformations",
                    ].map((c, i) => (
                      <th
                        key={c}
                        scope="col"
                        className={cn(
                          "px-3 py-2 text-xs font-medium",
                          i < 2 ? "text-start" : "text-end"
                        )}
                      >
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {usage.map((u) => (
                    <tr
                      key={u.day.toISOString()}
                      className="border-b last:border-0"
                    >
                      <td className="px-3 py-2">
                        {u.day.toISOString().slice(0, 10)}
                      </td>
                      <td className="px-3 py-2">{u.plan ?? "—"}</td>
                      <td className="px-3 py-2 text-end tabular-nums">
                        {u.creditsUsed === null
                          ? "—"
                          : u.creditsUsed.toFixed(2)}
                        {u.creditsLimit !== null ? ` / ${u.creditsLimit}` : ""}
                      </td>
                      <td className="px-3 py-2 text-end tabular-nums">
                        {gb(u.storageBytes)}
                      </td>
                      <td className="px-3 py-2 text-end tabular-nums">
                        {gb(u.bandwidthBytes)}
                      </td>
                      <td className="px-3 py-2 text-end tabular-nums">
                        {u.transformations?.toString() ?? "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}

function gb(bytes: bigint | null): string {
  if (bytes === null) return "—";
  return `${(Number(bytes) / 1e9).toLocaleString("en-US", { maximumFractionDigits: 2 })} GB`;
}
