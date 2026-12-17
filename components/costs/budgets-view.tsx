"use client";

import { useState } from "react";
import Link from "next/link";
import { syncAiBudgetAction } from "@/app/(console)/costs/actions";
import { BudgetForm } from "@/components/costs/budget-form";
import { useAdminAction } from "@/components/admin/use-admin-action";
import { FormError } from "@/components/auth/form-message";
import { DateTime, Money, StatusBadge } from "@/components/shared";
import { Button } from "@/components/ui/button";
import { microToUsdInput } from "@/lib/costs/input";
import { cn } from "@/lib/utils";

export type BudgetRowView = {
  vendor: string;
  name: string;
  /** Integer micro-USD as string (safe for RSC → Client serialization). */
  currentBudgetMicroUsd: string | null;
  currentSpendMicroUsd: string | null;
  spendBasis: string;
  upcoming: { effectiveFrom: string; amountMicroUsd: string | null }[];
};

export type AiSyncView = {
  backofficeMicroUsd: string | null;
  klecxMicroUsd: string | null;
  klecxUpdatedAt: string | null;
  inSync: boolean;
  errorMessage: string | null;
};

function utilizationOf(
  spendMicro: bigint | null,
  budgetMicro: bigint | null
): number | null {
  if (spendMicro === null || budgetMicro === null || budgetMicro <= 0n)
    return null;
  return Math.round((Number(spendMicro) / Number(budgetMicro)) * 100);
}

/**
 * Interactive table and AI-budget sync panel for Costs → Budgets (Step 3.5).
 */
export function BudgetsView({
  month,
  vendors,
  aiSync,
}: {
  month: string;
  vendors: BudgetRowView[];
  aiSync: AiSyncView;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [syncOk, setSyncOk] = useState(false);
  const { run, pending, error, dialog } = useAdminAction<{
    monthlyAiBudgetMicroUsd: number | null;
    updatedAt: string | null;
  }>();

  const backofficeAi =
    aiSync.backofficeMicroUsd === null
      ? null
      : BigInt(aiSync.backofficeMicroUsd);
  const klecxAi =
    aiSync.klecxMicroUsd === null ? null : BigInt(aiSync.klecxMicroUsd);

  return (
    <div className="space-y-6">
      {dialog}

      {/* AI budget sync card */}
      <section
        aria-label="AI budget sync with Klecx"
        className="bg-card rounded-lg border p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold">
                AI provider budget alert (Klecx)
              </h2>
              {aiSync.errorMessage ? (
                <StatusBadge tone="warning">
                  Sync status unavailable
                </StatusBadge>
              ) : aiSync.inSync ? (
                <StatusBadge tone="success">Synced with Klecx</StatusBadge>
              ) : (
                <StatusBadge tone="warning">Out of sync</StatusBadge>
              )}
            </div>
            <p className="text-muted-foreground text-sm">
              Klecx checks month-to-date AI provider cost against this budget in
              its hourly alert run and raises{" "}
              <code className="text-foreground text-xs">budget_exceeded</code>{" "}
              when exceeded.
            </p>
            <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm">
              <div>
                <dt className="text-muted-foreground text-xs">
                  Backoffice ({month})
                </dt>
                <dd className="font-medium">
                  {backofficeAi === null ? (
                    "No budget"
                  ) : (
                    <Money microUsd={backofficeAi} />
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground text-xs">
                  Active in Klecx
                </dt>
                <dd className="font-medium">
                  {aiSync.errorMessage ? (
                    "—"
                  ) : klecxAi === null ? (
                    "No budget"
                  ) : (
                    <Money microUsd={klecxAi} />
                  )}
                </dd>
              </div>
              {aiSync.klecxUpdatedAt ? (
                <div>
                  <dt className="text-muted-foreground text-xs">
                    Last updated in Klecx
                  </dt>
                  <dd className="font-medium">
                    <DateTime value={aiSync.klecxUpdatedAt} />
                  </dd>
                </div>
              ) : null}
            </dl>
            {aiSync.errorMessage ? (
              <p className="text-warning mt-2 text-xs">{aiSync.errorMessage}</p>
            ) : null}
          </div>

          <div className="flex flex-col items-end gap-2">
            <Button
              type="button"
              variant={aiSync.inSync ? "outline" : "default"}
              disabled={pending}
              onClick={() => {
                setSyncOk(false);
                run(
                  () => syncAiBudgetAction(),
                  () => {
                    setSyncOk(true);
                  }
                );
              }}
            >
              {pending ? "Syncing…" : "Sync AI budget to Klecx"}
            </Button>
            {syncOk ? (
              <p role="status" className="text-success text-xs">
                Synced to Klecx.
              </p>
            ) : null}
            <FormError message={error} />
          </div>
        </div>
      </section>

      {/* Per-vendor budgets table */}
      <div className="bg-card overflow-x-auto rounded-lg border">
        <table className="w-full border-collapse text-sm">
          <caption className="sr-only">Vendor budgets for {month}</caption>
          <thead className="text-muted-foreground bg-muted/40 border-b">
            <tr>
              <th className="px-4 py-2.5 text-left font-medium">Vendor</th>
              <th className="px-4 py-2.5 text-right font-medium">
                {month} spend
              </th>
              <th className="px-4 py-2.5 text-right font-medium">
                Monthly budget
              </th>
              <th className="px-4 py-2.5 text-left font-medium">Status</th>
              <th className="px-4 py-2.5 text-right font-medium">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {vendors.map((v) => {
              const budget =
                v.currentBudgetMicroUsd === null
                  ? null
                  : BigInt(v.currentBudgetMicroUsd);
              const spend =
                v.currentSpendMicroUsd === null
                  ? null
                  : BigInt(v.currentSpendMicroUsd);
              const pct = utilizationOf(spend, budget);
              const isOpen = editing === v.vendor;
              const currentInput =
                budget === null ? "" : microToUsdInput(budget);

              return (
                <tr key={v.vendor} className="align-top">
                  <td className="px-4 py-3">
                    <div className="flex flex-col gap-0.5">
                      <Link
                        href={`/costs/vendors/${v.vendor}`}
                        className="font-medium hover:underline"
                      >
                        {v.name}
                      </Link>
                      {v.vendor === "ai_provider" ? (
                        <span className="text-muted-foreground text-xs">
                          Synced to Klecx alert checks
                        </span>
                      ) : null}
                      {v.upcoming.length > 0 ? (
                        <span className="text-muted-foreground text-xs">
                          Scheduled:{" "}
                          {v.upcoming.map((u, idx) => (
                            <span key={u.effectiveFrom}>
                              {idx > 0 ? ", " : ""}
                              {u.effectiveFrom} →{" "}
                              {u.amountMicroUsd === null ? (
                                "none"
                              ) : (
                                <Money microUsd={BigInt(u.amountMicroUsd)} />
                              )}
                            </span>
                          ))}
                        </span>
                      ) : null}
                      {isOpen ? (
                        <div className="bg-muted/30 mt-3 rounded-md border p-4">
                          <BudgetForm
                            vendor={v.vendor}
                            defaultMonth={month}
                            current={currentInput}
                          />
                        </div>
                      ) : null}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {spend === null ? (
                      <span className="text-muted-foreground">—</span>
                    ) : (
                      <Money microUsd={spend} />
                    )}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {budget === null ? (
                      <span className="text-muted-foreground">No budget</span>
                    ) : (
                      <Money microUsd={budget} />
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {pct === null ? (
                      <StatusBadge tone="neutral">No budget</StatusBadge>
                    ) : (
                      <div className="flex flex-col gap-1">
                        <div className="flex items-center gap-2">
                          <StatusBadge
                            tone={
                              pct > 100
                                ? "danger"
                                : pct >= 80
                                  ? "warning"
                                  : "success"
                            }
                          >
                            {pct > 100
                              ? `Over (${pct}%)`
                              : pct >= 80
                                ? `Near (${pct}%)`
                                : `${pct}%`}
                          </StatusBadge>
                        </div>
                        <div className="bg-muted h-1.5 w-28 overflow-hidden rounded-full">
                          <div
                            className={cn(
                              "h-full rounded-full",
                              pct > 100
                                ? "bg-danger"
                                : pct >= 80
                                  ? "bg-warning"
                                  : "bg-success"
                            )}
                            style={{ width: `${Math.min(100, pct)}%` }}
                          />
                        </div>
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setEditing(isOpen ? null : v.vendor)}
                    >
                      {isOpen ? "Close" : "Edit budget"}
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
