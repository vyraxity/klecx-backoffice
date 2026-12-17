"use server";

import { runAdminAction } from "@/server/authz/actions";
import {
  addCostEntry,
  endRecurringCost,
  removeCostEntry,
  saveCostSettings,
  setVendorBudget,
  type CostEntryInput,
  type CostSettingsInput,
} from "@/server/services/cost-entries";
import { fetchCloudinaryUsageNow } from "@/server/services/pnl";
import { syncAiBudgetToKlecx } from "@/server/services/budgets";

/** Costs → Vendors & invoices, Budgets, and Cost settings (`costs.manage`, checked by the services; every change audited). */

export async function addCostEntryAction(input: CostEntryInput) {
  return runAdminAction((actor) => addCostEntry(actor, input));
}

export async function removeCostEntryAction(entryId: string, reason: string) {
  return runAdminAction((actor) => removeCostEntry(actor, entryId, reason));
}

export async function endRecurringCostAction(
  entryId: string,
  endMonth: string,
  reason: string
) {
  return runAdminAction((actor) =>
    endRecurringCost(actor, entryId, endMonth, reason)
  );
}

export async function saveCostSettingsAction(input: CostSettingsInput) {
  return runAdminAction((actor) => saveCostSettings(actor, input));
}

export async function setVendorBudgetAction(input: {
  vendor: string;
  effectiveFrom: string;
  amountUsd: string;
  reason: string;
}) {
  return runAdminAction((actor) => setVendorBudget(actor, input));
}

export async function syncAiBudgetAction(input?: {
  reason?: string;
  idempotencyKey?: string;
}) {
  return runAdminAction((actor) => syncAiBudgetToKlecx(actor, input));
}

export async function fetchCloudinaryUsageAction() {
  return runAdminAction((actor) => fetchCloudinaryUsageNow(actor));
}
