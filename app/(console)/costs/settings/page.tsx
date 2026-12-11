import type { Metadata } from "next";
import { requirePermission } from "@/server/authz/permissions";
import { listCostSettings, settingsIn } from "@/server/services/cost-entries";
import { Money, PageHeader, StatusBadge } from "@/components/shared";
import { CostSettingsForm } from "@/components/costs/settings-form";
import { microToUsdInput } from "@/lib/costs/input";
import { inForce } from "@/lib/costs/pnl";
import { monthLabel, monthOf } from "@/lib/costs/months";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Cost settings" };

const percent = (bps: number) => (bps / 100).toFixed(2).replace(/\.?0+$/, "");

/**
 * Costs → Cost settings (guide Step 3.4, `costs.manage`): Creem's fee rate,
 * the storage $/GB fallback and Cloudinary's price per credit, each in force
 * from a month (history kept, so past months keep the rates they had).
 */
export default async function CostSettingsPage() {
  await requirePermission("costs.manage");
  const rows = await listCostSettings();
  const month = monthOf(new Date());
  const now = settingsIn(rows, month);
  const inForceFrom = inForce(rows, month)?.effectiveFrom ?? null;
  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        title="Cost settings"
        description="Rates the Monthly P&L uses where there's no invoice. A change applies from the month you choose; earlier months keep their rates."
        breadcrumbs={[
          { label: "Vendors & invoices", href: "/costs/vendors" },
          { label: "Cost settings" },
        ]}
      />
      <section
        className="bg-card mb-8 rounded-lg border p-4 sm:p-5"
        aria-labelledby="edit-heading"
      >
        <h2 id="edit-heading" className="mb-4 text-base font-semibold">
          Change the settings
        </h2>
        <CostSettingsForm
          defaultMonth={month}
          defaults={{
            creemFeePercent: percent(now.creemFeeBasisPoints),
            creemFeeFixedUsd: microToUsdInput(now.creemFeeFixedMicroUsd),
            storageUsdPerGb: microToUsdInput(now.storageMicroUsdPerGb),
            cloudinaryUsdPerCredit: microToUsdInput(
              now.cloudinaryMicroUsdPerCredit
            ),
          }}
        />
      </section>
      <section aria-labelledby="history-heading">
        <h2 id="history-heading" className="mb-3 text-base font-semibold">
          History
        </h2>
        <div className="bg-card overflow-x-auto rounded-lg border">
          <table className="w-full border-collapse text-sm">
            <thead className="text-muted-foreground bg-muted/40 border-b">
              <tr>
                {[
                  "From",
                  "Creem fee",
                  "Storage per GB",
                  "Cloudinary per credit",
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
              {[...rows].reverse().map((r) => (
                <tr key={r.effectiveFrom} className="border-b last:border-0">
                  <th scope="row" className="px-3 py-2 text-start font-normal">
                    {monthLabel(r.effectiveFrom)}
                    {r.effectiveFrom === inForceFrom ? (
                      <StatusBadge tone="success" className="ms-2">
                        in force
                      </StatusBadge>
                    ) : null}
                  </th>
                  <td className="px-3 py-2 text-end tabular-nums">
                    {percent(r.creemFeeBasisPoints)} % +{" "}
                    <Money microUsd={r.creemFeeFixedMicroUsd} />
                  </td>
                  <td className="px-3 py-2 text-end">
                    <Money microUsd={r.storageMicroUsdPerGb} precision="auto" />
                  </td>
                  <td className="px-3 py-2 text-end">
                    <Money
                      microUsd={r.cloudinaryMicroUsdPerCredit}
                      precision="auto"
                    />
                  </td>
                </tr>
              ))}
              <tr>
                <th
                  scope="row"
                  className="text-muted-foreground px-3 py-2 text-start font-normal"
                >
                  Defaults (before the first row)
                  {inForceFrom === null ? (
                    <StatusBadge tone="success" className="ms-2">
                      in force
                    </StatusBadge>
                  ) : null}
                </th>
                <td className="px-3 py-2 text-end tabular-nums">
                  3.9 % + $0.40
                </td>
                <td className="px-3 py-2 text-end">—</td>
                <td className="px-3 py-2 text-end">—</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
