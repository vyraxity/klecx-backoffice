import "server-only";
import { randomUUID } from "node:crypto";
import { authorize, Refused, type Actor } from "@/server/authz/permissions";
import {
  KlecxError,
  klecxFor,
  type KlecxErrorView,
} from "@/server/klecx/client";
import {
  budgetIn,
  listBudgets,
  type BudgetRow,
} from "@/server/services/cost-entries";
import { getVendorOverview } from "@/server/services/pnl";
import { klecxAiBudgetSchema } from "@/lib/schemas/klecx/monitoring";
import { monthOf } from "@/lib/costs/months";
import { VENDOR_KEYS, VENDOR_NAMES, type VendorKey } from "@/lib/costs/vendors";

/**
 * Step 3.5 — Costs → Budgets (`costs.manage`).
 *
 * Lists every vendor's active monthly budget against current-month spend and
 * keeps the AI provider's monthly budget in sync with Klecx's
 * `monitoring_settings` (`PUT /api/v1/admin/costs/budget`) so Klecx's
 * `budget_exceeded` alert fires when MTD AI spend crosses the limit.
 */

export type VendorBudgetStatus = {
  vendor: VendorKey;
  name: string;
  /** Active budget in force for the current UTC month (null = no budget). */
  currentBudgetMicroUsd: bigint | null;
  /** Current month spend from P&L (null when Klecx estimates are unavailable). */
  currentSpendMicroUsd: bigint | null;
  /** Basis of currentSpendMicroUsd (invoiced | recurring | estimate | missing). */
  spendBasis: string;
  /** Scheduled future budget entries (`effectiveFrom > currentMonth`). */
  upcoming: { effectiveFrom: string; amountMicroUsd: bigint | null }[];
};

export type AiBudgetSyncStatus = {
  backofficeMicroUsd: bigint | null;
  klecxMicroUsd: bigint | null;
  klecxUpdatedAt: string | null;
  inSync: boolean;
  error: KlecxErrorView | { code: "forbidden"; message: string } | null;
};

export type BudgetsOverview = {
  month: string;
  vendors: VendorBudgetStatus[];
  aiBudgetSync: AiBudgetSyncStatus;
  klecxSpendError:
    | KlecxErrorView
    | { code: "forbidden"; message: string }
    | null;
};

async function readKlecxAiBudget(actor: Actor): Promise<{
  microUsd: bigint | null;
  updatedAt: string | null;
  error: AiBudgetSyncStatus["error"];
}> {
  try {
    const klecx = await klecxFor(actor);
    const res = await klecx.get(
      "/api/v1/admin/costs/budget",
      klecxAiBudgetSchema
    );
    return {
      microUsd:
        res.monthlyAiBudgetMicroUsd === null
          ? null
          : BigInt(Math.round(res.monthlyAiBudgetMicroUsd)),
      updatedAt: res.updatedAt,
      error: null,
    };
  } catch (err) {
    if (err instanceof KlecxError) {
      return { microUsd: null, updatedAt: null, error: err.toView() };
    }
    if (err instanceof Refused && err.code === "forbidden") {
      return {
        microUsd: null,
        updatedAt: null,
        error: {
          code: "forbidden",
          message: "Reading Klecx's active AI budget requires costs.read.",
        },
      };
    }
    throw err;
  }
}

/** Loads the Costs → Budgets overview (`costs.manage`). */
export async function getBudgetsOverview(
  actor: Actor,
  opts: { now?: Date } = {}
): Promise<BudgetsOverview> {
  await authorize(actor, "costs.manage", { action: "costs.budgets_viewed" });
  const now = opts.now ?? new Date();
  const currentMonth = monthOf(now);

  const [pnlReport, budgets, klecxBudget] = await Promise.all([
    getVendorOverview(actor, { now }),
    listBudgets(),
    readKlecxAiBudget(actor),
  ]);

  const currentPnl =
    pnlReport.months.find((m) => m.month === currentMonth) ??
    pnlReport.months[0];

  const upcomingByVendor = new Map<string, BudgetRow[]>();
  for (const row of budgets) {
    if (row.effectiveFrom > currentMonth) {
      const list = upcomingByVendor.get(row.vendorId) ?? [];
      list.push(row);
      upcomingByVendor.set(row.vendorId, list);
    }
  }

  const vendors: VendorBudgetStatus[] = VENDOR_KEYS.map((vendor) => {
    const line =
      vendor === "ai_provider"
        ? currentPnl?.ai
        : vendor === "creem_fees"
          ? currentPnl?.feesVendor
          : currentPnl?.others.find((o) => o.vendor === vendor);

    const currentBudgetMicroUsd = budgetIn(budgets, vendor, currentMonth);
    const upcoming = (upcomingByVendor.get(vendor) ?? []).map((r) => ({
      effectiveFrom: r.effectiveFrom,
      amountMicroUsd: r.amountMicroUsd,
    }));

    return {
      vendor,
      name: VENDOR_NAMES[vendor],
      currentBudgetMicroUsd,
      currentSpendMicroUsd: line ? line.amount : null,
      spendBasis: line?.basis ?? "missing",
      upcoming,
    };
  });

  const backofficeAi = budgetIn(budgets, "ai_provider", currentMonth);
  const inSync =
    klecxBudget.error === null && backofficeAi === klecxBudget.microUsd;

  return {
    month: currentMonth,
    vendors,
    aiBudgetSync: {
      backofficeMicroUsd: backofficeAi,
      klecxMicroUsd: klecxBudget.microUsd,
      klecxUpdatedAt: klecxBudget.updatedAt,
      inSync,
      error: klecxBudget.error,
    },
    klecxSpendError: pnlReport.klecxError,
  };
}

/**
 * Pushes the backoffice's current-month AI provider budget to Klecx's
 * `monitoring_settings` (`PUT /api/v1/admin/costs/budget`, audited on both sides).
 */
export async function syncAiBudgetToKlecx(
  actor: Actor,
  input: { reason?: string; idempotencyKey?: string; now?: Date } = {}
): Promise<{
  monthlyAiBudgetMicroUsd: number | null;
  updatedAt: string | null;
}> {
  await authorize(actor, "costs.manage", {
    action: "cost_budget.synced_to_klecx",
    targetType: "vendor",
    targetId: "ai_provider",
  });
  const now = input.now ?? new Date();
  const currentMonth = monthOf(now);
  const budgets = await listBudgets();
  const active = budgetIn(budgets, "ai_provider", currentMonth);
  const payload = {
    monthlyAiBudgetMicroUsd: active === null ? null : Number(active),
  };
  const reason =
    input.reason?.trim() ||
    `Sync ${currentMonth} AI monthly budget from Costs → Budgets`;
  const klecx = await klecxFor(actor);
  const res = await klecx.put(
    "/api/v1/admin/costs/budget",
    payload,
    klecxAiBudgetSchema,
    {
      idempotencyKey: input.idempotencyKey ?? `ai-budget-${randomUUID()}`,
      reason,
      audit: {
        action: "cost_budget.synced_to_klecx",
        targetType: "vendor",
        targetId: "ai_provider",
        metadata: {
          month: currentMonth,
          amountMicroUsd: payload.monthlyAiBudgetMicroUsd,
        },
      },
    }
  );
  return {
    monthlyAiBudgetMicroUsd: res.monthlyAiBudgetMicroUsd,
    updatedAt: res.updatedAt,
  };
}
