"use client";

import { useMemo, useState } from "react";
import { RotateCcw, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Credits, Money, StatusBadge } from "@/components/shared";
import {
  EstimatedBadge,
  FormulaTooltip,
} from "@/components/costs/formula-tooltip";
import { COST_FORMULAS, labelForPlanInterval } from "@/lib/costs/labels";
import { formatPercent } from "@/lib/costs/ranges";
import {
  computeWhatIfProjection,
  CURRENT_PROVIDER_PRICES,
  initialPlanOverrides,
  JAN_2027_PROVIDER_PRICES,
  planSlotKey,
  type PlanOverride,
  type ProviderPriceConfig,
} from "@/lib/costs/what-if";
import type {
  KlecxCostBreakdown,
  KlecxCostUnitEconomics,
} from "@/lib/schemas/klecx/costs";

export type WhatIfSimulatorProps = {
  baselineUnitEconomics: KlecxCostUnitEconomics;
  baselineModelBreakdown: KlecxCostBreakdown;
};

const PROVIDER_FIELDS: readonly {
  key: keyof ProviderPriceConfig;
  label: string;
  unit: string;
  step: string;
}[] = [
  {
    key: "standardInPerM",
    label: "Standard Reasoning input",
    unit: "$/1M tok",
    step: "0.05",
  },
  {
    key: "standardOutPerM",
    label: "Standard Reasoning output",
    unit: "$/1M tok",
    step: "0.25",
  },
  {
    key: "economyInPerM",
    label: "Fast & Efficient input",
    unit: "$/1M tok",
    step: "0.05",
  },
  {
    key: "economyOutPerM",
    label: "Fast & Efficient output",
    unit: "$/1M tok",
    step: "0.10",
  },
  {
    key: "perImageUsd",
    label: "Image Standard",
    unit: "$/image",
    step: "0.005",
  },
  {
    key: "perSearchQueryUsd",
    label: "Search grounding",
    unit: "$/query",
    step: "0.001",
  },
  {
    key: "speechPerSecondUsd",
    label: "Read-aloud audio",
    unit: "$/sec",
    step: "0.00005",
  },
];

/**
 * Browser-only What-if margin simulator (guide Step 3.3).
 * Adjust a plan's monthly price or monthly credits, or edit provider prices,
 * to see projected monthly margins at the last 30 days' usage volume. Nothing
 * is persisted or sent to Klecx.
 */
export function WhatIfSimulator({
  baselineUnitEconomics,
  baselineModelBreakdown,
}: WhatIfSimulatorProps) {
  const paidRows = useMemo(
    () => baselineUnitEconomics.rows.filter((r) => r.plan !== "FREE"),
    [baselineUnitEconomics.rows]
  );

  const defaultPlans = useMemo(
    () => initialPlanOverrides(baselineUnitEconomics.rows),
    [baselineUnitEconomics.rows]
  );

  const [selectedSlot, setSelectedSlot] = useState<string>(
    paidRows[0] ? planSlotKey(paidRows[0].plan, paidRows[0].interval) : "LITE|month"
  );
  const [plans, setPlans] = useState<Record<string, PlanOverride>>(defaultPlans);
  const [providerPrices, setProviderPrices] = useState<ProviderPriceConfig>(
    CURRENT_PROVIDER_PRICES
  );

  const projection = useMemo(
    () =>
      computeWhatIfProjection(
        baselineUnitEconomics.rows,
        baselineModelBreakdown.rows,
        baselineUnitEconomics.range.days,
        { plans, providerPrices }
      ),
    [
      baselineUnitEconomics.rows,
      baselineUnitEconomics.range.days,
      baselineModelBreakdown.rows,
      plans,
      providerPrices,
    ]
  );

  const selectedPlanOverride = plans[selectedSlot] ?? {
    monthlyPriceUsd: 0,
    monthlyCredits: 0,
  };
  const selectedPlanResult = projection.rows.find(
    (r) => r.slotKey === selectedSlot
  );

  function updatePlanField(field: keyof PlanOverride, raw: string) {
    const num = Number(raw);
    if (raw !== "" && !Number.isFinite(num)) return;
    setPlans((prev) => ({
      ...prev,
      [selectedSlot]: {
        ...(prev[selectedSlot] ?? { monthlyPriceUsd: 0, monthlyCredits: 0 }),
        [field]: raw === "" ? 0 : Math.max(0, num),
      },
    }));
  }

  function updateProviderPrice(key: keyof ProviderPriceConfig, raw: string) {
    const num = Number(raw);
    if (raw !== "" && !Number.isFinite(num)) return;
    setProviderPrices((prev) => ({
      ...prev,
      [key]: raw === "" ? 0 : Math.max(0, num),
    }));
  }

  function handleReset() {
    setPlans(defaultPlans);
    setProviderPrices(CURRENT_PROVIDER_PRICES);
  }

  return (
    <section
      aria-labelledby="what-if-heading"
      className="bg-card space-y-5 rounded-lg border p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b pb-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <SlidersHorizontal
              aria-hidden="true"
              className="text-muted-foreground h-4 w-4"
            />
            <h2 id="what-if-heading" className="text-base font-semibold">
              What-if monthly margin simulator
            </h2>
            <EstimatedBadge />
            <FormulaTooltip
              label="What-if projection"
              formula="Holds last 30 days' usage volume and paying accounts constant. Scales subscription MRR by edited plan prices, scales realized value by (edited $/credit ÷ current $/credit) so Free & top-up grants stay $0 (A5 §2), and scales provider cost by the ratio of edited vs current provider prices on last 30 days' model usage."
            />
          </div>
          <p className="text-muted-foreground text-xs">
            Computed in your browser from the last {baselineUnitEconomics.range.days}{" "}
            days of usage ({baselineUnitEconomics.range.from} to{" "}
            {baselineUnitEconomics.range.to} UTC). Nothing is saved.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setProviderPrices(JAN_2027_PROVIDER_PRICES)}
          >
            Apply Jan 2027 provider prices
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={handleReset}
          >
            <RotateCcw aria-hidden="true" className="h-3.5 w-3.5" />
            Reset
          </Button>
        </div>
      </div>

      {/* Editor grid: Plan pricing + Provider prices */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Plan editor */}
        <div className="space-y-3 rounded-md border p-4">
          <h3 className="text-sm font-medium">1. Plan price &amp; credits</h3>
          <div className="space-y-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="whatif-plan-select">Plan &amp; interval</Label>
              <select
                id="whatif-plan-select"
                value={selectedSlot}
                onChange={(e) => setSelectedSlot(e.target.value)}
                className="bg-card h-9 rounded-md border px-2.5 text-sm"
              >
                {paidRows.map((r) => {
                  const slot = planSlotKey(r.plan, r.interval);
                  return (
                    <option key={slot} value={slot}>
                      {labelForPlanInterval(r.plan, r.interval)} (
                      {r.payingAccounts} paying)
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="whatif-plan-price">
                  Effective monthly price (USD)
                </Label>
                <Input
                  id="whatif-plan-price"
                  type="number"
                  min={0}
                  step="0.01"
                  value={selectedPlanOverride.monthlyPriceUsd}
                  onChange={(e) =>
                    updatePlanField("monthlyPriceUsd", e.target.value)
                  }
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="whatif-plan-credits">
                  Monthly credit allowance
                </Label>
                <Input
                  id="whatif-plan-credits"
                  type="number"
                  min={0}
                  step="50"
                  value={selectedPlanOverride.monthlyCredits}
                  onChange={(e) =>
                    updatePlanField("monthlyCredits", e.target.value)
                  }
                />
              </div>
            </div>

            {selectedPlanResult ? (
              <div className="bg-muted/40 flex flex-wrap items-center justify-between gap-2 rounded-md p-2.5 text-xs tabular-nums">
                <span className="text-muted-foreground">
                  Value per credit (A5 §2):
                </span>
                <span>
                  <Money
                    microUsd={BigInt(
                      selectedPlanResult.baselineValuePerCreditMicroUsd
                    )}
                    precision="exact"
                  />{" "}
                  →{" "}
                  <strong className="text-foreground">
                    <Money
                      microUsd={BigInt(
                        selectedPlanResult.projectedValuePerCreditMicroUsd
                      )}
                      precision="exact"
                    />
                  </strong>
                </span>
              </div>
            ) : null}
          </div>
        </div>

        {/* Provider price editor */}
        <div className="space-y-3 rounded-md border p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-medium">2. Provider unit prices</h3>
            <StatusBadge
              tone={
                projection.providerCostMultiplier > 1.005
                  ? "warning"
                  : projection.providerCostMultiplier < 0.995
                    ? "success"
                    : "neutral"
              }
            >
              Cost factor: {projection.providerCostMultiplier.toFixed(2)}×
            </StatusBadge>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {PROVIDER_FIELDS.map((field) => (
              <div key={field.key} className="flex flex-col gap-1">
                <Label
                  htmlFor={`whatif-price-${field.key}`}
                  className="text-xs"
                >
                  {field.label}{" "}
                  <span className="text-muted-foreground font-normal">
                    ({field.unit})
                  </span>
                </Label>
                <Input
                  id={`whatif-price-${field.key}`}
                  type="number"
                  min={0}
                  step={field.step}
                  value={providerPrices[field.key]}
                  onChange={(e) =>
                    updateProviderPrice(field.key, e.target.value)
                  }
                  className="h-8 text-xs tabular-nums"
                />
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Projected totals summary */}
      <div
        data-testid="whatif-totals"
        className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
      >
        <div className="rounded-md border p-3">
          <div className="text-muted-foreground flex items-center gap-1 text-xs">
            <span>Projected monthly MRR</span>
            <FormulaTooltip
              label="Projected monthly MRR"
              formula="Sum of paying accounts × edited effective monthly plan price across all paid tiers."
            />
          </div>
          <div className="mt-1 text-lg font-semibold tabular-nums">
            <Money
              microUsd={BigInt(
                projection.totals.projectedMonthlyRevenueMicroUsd
              )}
            />
          </div>
          <div className="text-muted-foreground mt-0.5 text-xs tabular-nums">
            Baseline:{" "}
            <Money
              microUsd={BigInt(
                projection.totals.baselineMonthlyRevenueMicroUsd
              )}
            />
          </div>
        </div>

        <div className="rounded-md border p-3">
          <div className="text-muted-foreground flex items-center gap-1 text-xs">
            <span>Projected AI cost (est.)</span>
            <FormulaTooltip
              label="Projected AI cost"
              formula={COST_FORMULAS.providerCost}
            />
          </div>
          <div className="mt-1 text-lg font-semibold tabular-nums">
            <Money
              microUsd={BigInt(
                projection.totals.projectedMonthlyProviderCostMicroUsd
              )}
            />
          </div>
          <div className="text-muted-foreground mt-0.5 text-xs tabular-nums">
            Baseline:{" "}
            <Money
              microUsd={BigInt(
                projection.totals.baselineMonthlyProviderCostMicroUsd
              )}
            />
          </div>
        </div>

        <div className="rounded-md border p-3">
          <div className="text-muted-foreground flex items-center gap-1 text-xs">
            <span>Projected sub margin (est.)</span>
            <FormulaTooltip
              label="Projected subscription margin"
              formula="Projected monthly subscription revenue (MRR) − projected monthly AI provider cost (including Free tier acquisition cost)."
            />
          </div>
          <div className="mt-1 flex items-baseline gap-2 text-lg font-semibold tabular-nums">
            <Money
              microUsd={BigInt(
                projection.totals.projectedMonthlySubMarginMicroUsd
              )}
              signed
              colorize
            />
            <span className="text-muted-foreground text-xs font-medium">
              {formatPercent(projection.totals.projectedSubMarginPct)}
            </span>
          </div>
          <div className="text-muted-foreground mt-0.5 text-xs tabular-nums">
            Delta:{" "}
            <Money
              microUsd={BigInt(projection.totals.subMarginDeltaMicroUsd)}
              signed
              colorize
            />
          </div>
        </div>

        <div className="rounded-md border p-3">
          <div className="text-muted-foreground flex items-center gap-1 text-xs">
            <span>Projected call margin (est.)</span>
            <FormulaTooltip
              label="Projected call margin"
              formula={COST_FORMULAS.callMargin}
            />
          </div>
          <div className="mt-1 flex items-baseline gap-2 text-lg font-semibold tabular-nums">
            <Money
              microUsd={BigInt(
                projection.totals.projectedMonthlyCallMarginMicroUsd
              )}
              signed
              colorize
            />
            <span className="text-muted-foreground text-xs font-medium">
              {formatPercent(projection.totals.projectedCallMarginPct)}
            </span>
          </div>
          <div className="text-muted-foreground mt-0.5 text-xs tabular-nums">
            Delta:{" "}
            <Money
              microUsd={BigInt(projection.totals.callMarginDeltaMicroUsd)}
              signed
              colorize
            />
          </div>
        </div>
      </div>

      {/* Per-plan projection table */}
      <div className="overflow-x-auto rounded-md border">
        <table className="w-full border-collapse text-xs sm:text-sm">
          <caption className="sr-only">
            Projected monthly margins by plan and billing interval
          </caption>
          <thead className="text-muted-foreground bg-muted/40 border-b">
            <tr>
              <th scope="col" className="px-3 py-2 text-start font-medium">
                Plan &amp; interval
              </th>
              <th scope="col" className="px-3 py-2 text-end font-medium">
                Price / mo
              </th>
              <th scope="col" className="px-3 py-2 text-end font-medium">
                Credits / mo
              </th>
              <th scope="col" className="px-3 py-2 text-end font-medium">
                $/credit
              </th>
              <th scope="col" className="px-3 py-2 text-end font-medium">
                Proj. MRR
              </th>
              <th scope="col" className="px-3 py-2 text-end font-medium">
                Proj. cost (est.)
              </th>
              <th scope="col" className="px-3 py-2 text-end font-medium">
                Proj. sub margin
              </th>
              <th scope="col" className="px-3 py-2 text-end font-medium">
                Delta vs current
              </th>
            </tr>
          </thead>
          <tbody>
            {projection.rows.map((r) => (
              <tr
                key={r.slotKey}
                className="hover:bg-muted/30 border-b tabular-nums last:border-0"
              >
                <td className="px-3 py-2 font-medium whitespace-nowrap">
                  {labelForPlanInterval(r.plan, r.interval)}
                </td>
                <td className="px-3 py-2 text-end whitespace-nowrap">
                  <Money microUsd={BigInt(r.projectedMonthlyPriceMicroUsd)} />
                </td>
                <td className="px-3 py-2 text-end whitespace-nowrap">
                  <Credits amount={r.projectedCreditsPerMonth} />
                </td>
                <td className="px-3 py-2 text-end whitespace-nowrap">
                  <Money
                    microUsd={BigInt(r.projectedValuePerCreditMicroUsd)}
                    precision="exact"
                  />
                </td>
                <td className="px-3 py-2 text-end whitespace-nowrap">
                  <Money microUsd={BigInt(r.projectedMonthlyRevenueMicroUsd)} />
                </td>
                <td className="px-3 py-2 text-end whitespace-nowrap">
                  <Money
                    microUsd={BigInt(r.projectedMonthlyProviderCostMicroUsd)}
                    precision="auto"
                  />
                </td>
                <td className="px-3 py-2 text-end whitespace-nowrap">
                  <Money
                    microUsd={BigInt(r.projectedMonthlySubMarginMicroUsd)}
                    signed
                    colorize
                  />{" "}
                  <span className="text-muted-foreground text-xs">
                    ({formatPercent(r.projectedSubMarginPct)})
                  </span>
                </td>
                <td className="px-3 py-2 text-end whitespace-nowrap">
                  <Money
                    microUsd={BigInt(r.subMarginDeltaMicroUsd)}
                    signed
                    colorize
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
