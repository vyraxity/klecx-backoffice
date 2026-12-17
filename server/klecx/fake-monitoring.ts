import "server-only";
import { z } from "zod";
import {
  klecxThresholdValuesSchema,
  type KlecxAiBudget,
  type KlecxMonitoringThresholds,
  type KlecxThresholdValues,
} from "@/lib/schemas/klecx/monitoring";

/**
 * Step 3.5 — fake Klecx handlers for `/api/v1/admin/monitoring/thresholds`
 * and `/api/v1/admin/costs/budget` (used by `server/klecx/fake.ts`).
 */

type Result =
  | { status: number; data: unknown }
  | {
      status: number;
      error: { code: string; message: string; details?: unknown };
    };

type Handler = (ctx: { body: unknown }) => Result;

const DEFAULT_THRESHOLDS: KlecxThresholdValues = {
  providerMinCalls: 10,
  providerFailureRate: 0.25,
  providerQuotaCount: 3,
  accountCostUsd: { FREE: 2, LITE: 2, STANDARD: 5, PRO: 10 },
  costToRevenue: 0.6,
  limitAbuseDays: 3,
  stuckMinutes: 15,
  dbConnectionShare: 0.8,
  webhookStuckMinutes: 15,
  searchCapShare: 0.8,
  jobStuckMinutes: 15,
  jobOverdueIntervals: 3,
  costDailySpikeMultiplier: 3,
  costDailySpikeMinUsd: 5,
  accountCostSpikeUsd: 15,
  planMarginMinCalls: 20,
  monthlyAiBudgetMicroUsd: null,
};

const patchSchema = klecxThresholdValuesSchema.partial().strict();
const budgetSchema = z
  .object({
    monthlyAiBudgetMicroUsd: z
      .number()
      .int()
      .positive()
      .max(1_000_000_000_000_000)
      .nullable(),
  })
  .strict();

function cloneDefaults(): KlecxThresholdValues {
  return {
    ...DEFAULT_THRESHOLDS,
    accountCostUsd: { ...DEFAULT_THRESHOLDS.accountCostUsd },
  };
}

let currentThresholds: KlecxThresholdValues = cloneDefaults();
let updatedAt: string | null = null;

export function resetFakeMonitoring() {
  currentThresholds = cloneDefaults();
  updatedAt = null;
}

export function setFakeAiBudget(microUsd: number | null) {
  currentThresholds = {
    ...currentThresholds,
    monthlyAiBudgetMicroUsd: microUsd,
  };
  updatedAt = new Date().toISOString();
}

export function fakeAiBudget(): KlecxAiBudget {
  return {
    monthlyAiBudgetMicroUsd: currentThresholds.monthlyAiBudgetMicroUsd,
    updatedAt,
  };
}

export function fakeMonitoringThresholds(): KlecxMonitoringThresholds {
  return {
    thresholds: {
      ...currentThresholds,
      accountCostUsd: { ...currentThresholds.accountCostUsd },
    },
    defaults: cloneDefaults(),
    updatedAt,
  };
}

export function fakeMonitoringRoutes(): Record<string, Handler> {
  return {
    "GET /api/v1/admin/monitoring/thresholds": () => ({
      status: 200,
      data: fakeMonitoringThresholds(),
    }),
    "PUT /api/v1/admin/monitoring/thresholds": ({ body }) => {
      const parsed = patchSchema.safeParse(body);
      if (!parsed.success) {
        return {
          status: 400,
          error: { code: "invalid_input", message: "Invalid threshold values" },
        };
      }
      const entries = Object.entries(parsed.data).filter(
        ([, v]) => v !== undefined
      );
      if (entries.length === 0) {
        return {
          status: 400,
          error: {
            code: "bad_request",
            message: "Provide at least one threshold to update",
          },
        };
      }
      currentThresholds = {
        ...currentThresholds,
        ...parsed.data,
        accountCostUsd: parsed.data.accountCostUsd
          ? { ...parsed.data.accountCostUsd }
          : { ...currentThresholds.accountCostUsd },
      };
      updatedAt = new Date().toISOString();
      return { status: 200, data: fakeMonitoringThresholds() };
    },
    "GET /api/v1/admin/costs/budget": () => ({
      status: 200,
      data: fakeAiBudget(),
    }),
    "PUT /api/v1/admin/costs/budget": ({ body }) => {
      const parsed = budgetSchema.safeParse(body);
      if (!parsed.success) {
        return {
          status: 400,
          error: { code: "invalid_input", message: "Invalid AI budget value" },
        };
      }
      currentThresholds = {
        ...currentThresholds,
        monthlyAiBudgetMicroUsd: parsed.data.monthlyAiBudgetMicroUsd,
      };
      updatedAt = new Date().toISOString();
      return { status: 200, data: fakeAiBudget() };
    },
  };
}
