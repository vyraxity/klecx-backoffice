import "server-only";
import { randomUUID } from "node:crypto";
import { db } from "@/server/db/client";
import { audit } from "@/server/audit";
import { authorize, Refused, type Actor } from "@/server/authz/permissions";
import {
  KlecxError,
  klecxFor,
  type KlecxErrorView,
} from "@/server/klecx/client";
import { klecxAiBudgetSchema } from "@/lib/schemas/klecx/monitoring";
import { isMonth, monthOf } from "@/lib/costs/months";
import {
  CURRENCY_RE,
  parseOriginalAmount,
  parsePercentToBasisPoints,
  parseUsdToMicro,
} from "@/lib/costs/input";
import {
  DEFAULT_COST_SETTINGS,
  isVendorKey,
  type VendorKey,
} from "@/lib/costs/vendors";
import { inForce, type SettingsForMonth } from "@/lib/costs/pnl";

/**
 * Costs → Vendors & invoices and Cost settings (guide Step 3.4, `costs.manage`).
 * Every change writes an audit row in the same transaction, with the reason
 * staff gave. Entries are never deleted: removing one sets `removedAt`.
 */

const NOTE_MAX = 300;
const REASON_MAX = 500;

function reasonOf(
  reason: string | undefined,
  required: boolean
): string | null {
  const r = reason?.trim() ?? "";
  if (r.length > REASON_MAX)
    throw new Refused("invalid", "The reason is too long.");
  if (required && r.length < 3) throw new Refused("invalid", "Give a reason.");
  return r || null;
}

// ── Entries ─────────────────────────────────────────────────────────────────

export type CostEntryInput = {
  vendor: string;
  kind: "invoice" | "estimate" | "recurring";
  /** yyyy-mm; a recurring entry's first month. */
  month: string;
  /** Recurring only: last month (inclusive), empty = open-ended. */
  endMonth?: string;
  /** USD as typed ("125.50"). */
  amountUsd: string;
  /** ISO 4217 of the invoice as issued (default USD). */
  currency?: string;
  /** The amount in that currency, when not USD. */
  originalAmount?: string;
  note?: string;
};

export async function addCostEntry(
  actor: Actor,
  input: CostEntryInput
): Promise<{ id: string }> {
  await authorize(actor, "costs.manage", {
    action: "cost_entry.created",
    targetType: "vendor",
    targetId: input.vendor,
  });
  if (!isVendorKey(input.vendor))
    throw new Refused("invalid", "Unknown vendor.");
  if (!["invoice", "estimate", "recurring"].includes(input.kind))
    throw new Refused("invalid", "Choose invoice, estimate or recurring.");
  if (!isMonth(input.month)) throw new Refused("invalid", "Choose a month.");
  const endMonth = input.endMonth?.trim() || null;
  if (endMonth !== null) {
    if (input.kind !== "recurring")
      throw new Refused("invalid", "Only a recurring cost has an end month.");
    if (!isMonth(endMonth) || endMonth < input.month)
      throw new Refused(
        "invalid",
        "The end month must be the start month or later."
      );
  }
  const amount = parseUsdToMicro(input.amountUsd);
  if (amount === null)
    throw new Refused("invalid", "Enter the amount in USD, e.g. 125.50.");
  const currency = (input.currency?.trim() || "USD").toUpperCase();
  if (!CURRENCY_RE.test(currency))
    throw new Refused("invalid", "The currency is a 3-letter code, e.g. NGN.");
  let originalAmount: string | null = null;
  if (currency !== "USD") {
    originalAmount = parseOriginalAmount(input.originalAmount ?? "");
    if (originalAmount === null)
      throw new Refused(
        "invalid",
        `Enter the amount in ${currency} as on the invoice.`
      );
  }
  const note = input.note?.trim() || null;
  if (note && note.length > NOTE_MAX)
    throw new Refused("invalid", `The note is at most ${NOTE_MAX} characters.`);

  return db.$transaction(async (tx) => {
    const row = await tx.costEntry.create({
      data: {
        vendorId: input.vendor,
        month: input.month,
        endMonth,
        kind: input.kind,
        source: "manual",
        amountMicroUsd: amount,
        currency,
        originalAmount,
        note,
        createdById: actor.id,
      },
      select: { id: true },
    });
    await audit(
      {
        adminId: actor.id,
        action: "cost_entry.created",
        permission: "costs.manage",
        targetType: "cost_entry",
        targetId: row.id,
        metadata: {
          vendor: input.vendor,
          kind: input.kind,
          month: input.month,
          endMonth,
          amountMicroUsd: Number(amount),
          currency,
        },
        result: "ok",
        requestId: actor.requestId,
        ip: actor.ip,
      },
      tx
    );
    return row;
  });
}

export async function removeCostEntry(
  actor: Actor,
  entryId: string,
  reason: string
): Promise<void> {
  await authorize(actor, "costs.manage", {
    action: "cost_entry.removed",
    targetType: "cost_entry",
    targetId: entryId,
  });
  const why = reasonOf(reason, true);
  await db.$transaction(async (tx) => {
    const entry = await tx.costEntry.findUnique({ where: { id: entryId } });
    if (!entry || entry.removedAt)
      throw new Refused("not_found", "Entry not found.");
    await tx.costEntry.update({
      where: { id: entryId },
      data: { removedAt: new Date(), removedById: actor.id },
    });
    await audit(
      {
        adminId: actor.id,
        action: "cost_entry.removed",
        permission: "costs.manage",
        targetType: "cost_entry",
        targetId: entryId,
        reason: why,
        metadata: {
          vendor: entry.vendorId,
          kind: entry.kind,
          month: entry.month,
          amountMicroUsd: Number(entry.amountMicroUsd),
        },
        result: "ok",
        requestId: actor.requestId,
        ip: actor.ip,
      },
      tx
    );
  });
}

/** Stops a recurring cost after `endMonth` (inclusive). */
export async function endRecurringCost(
  actor: Actor,
  entryId: string,
  endMonth: string,
  reason?: string
): Promise<void> {
  await authorize(actor, "costs.manage", {
    action: "cost_entry.ended",
    targetType: "cost_entry",
    targetId: entryId,
  });
  const why = reasonOf(reason, false);
  if (!isMonth(endMonth))
    throw new Refused("invalid", "Choose the last month.");
  await db.$transaction(async (tx) => {
    const entry = await tx.costEntry.findUnique({ where: { id: entryId } });
    if (!entry || entry.removedAt)
      throw new Refused("not_found", "Entry not found.");
    if (entry.kind !== "recurring")
      throw new Refused("invalid", "Only a recurring cost can be ended.");
    if (endMonth < entry.month)
      throw new Refused("invalid", "The last month can't be before the first.");
    await tx.costEntry.update({ where: { id: entryId }, data: { endMonth } });
    await audit(
      {
        adminId: actor.id,
        action: "cost_entry.ended",
        permission: "costs.manage",
        targetType: "cost_entry",
        targetId: entryId,
        reason: why,
        metadata: { vendor: entry.vendorId, from: entry.endMonth, endMonth },
        result: "ok",
        requestId: actor.requestId,
        ip: actor.ip,
      },
      tx
    );
  });
}

export type CostEntryRow = {
  id: string;
  vendorId: string;
  month: string;
  endMonth: string | null;
  kind: "invoice" | "estimate" | "recurring";
  source: "manual" | "cloudinary_usage";
  amountMicroUsd: bigint;
  currency: string;
  originalAmount: string | null;
  note: string | null;
  createdByName: string | null;
  createdAt: Date;
};

/** Live entries (not removed), optionally of one vendor, newest month first. */
export async function listCostEntries(
  opts: { vendor?: VendorKey } = {}
): Promise<CostEntryRow[]> {
  const rows = await db.costEntry.findMany({
    where: {
      removedAt: null,
      ...(opts.vendor ? { vendorId: opts.vendor } : {}),
    },
    orderBy: [{ month: "desc" }, { createdAt: "desc" }],
    take: 2_000,
  });
  const ids = [
    ...new Set(rows.map((r) => r.createdById).filter(Boolean)),
  ] as string[];
  const admins = ids.length
    ? await db.admin.findMany({
        where: { id: { in: ids } },
        select: { id: true, name: true },
      })
    : [];
  const names = new Map(admins.map((a) => [a.id, a.name]));
  return rows.map((r) => ({
    id: r.id,
    vendorId: r.vendorId,
    month: r.month,
    endMonth: r.endMonth,
    kind: r.kind,
    source: r.source,
    amountMicroUsd: r.amountMicroUsd,
    currency: r.currency,
    originalAmount: r.originalAmount,
    note: r.note,
    createdByName: r.createdById ? (names.get(r.createdById) ?? null) : null,
    createdAt: r.createdAt,
  }));
}

export async function listVendors() {
  return db.vendor.findMany({ orderBy: { sortOrder: "asc" } });
}

// ── Settings ────────────────────────────────────────────────────────────────

export type CostSettingRow = SettingsForMonth & {
  effectiveFrom: string;
  createdAt: Date;
};

/** Every settings row, oldest first. */
export async function listCostSettings(): Promise<CostSettingRow[]> {
  const rows = await db.costSetting.findMany({
    orderBy: { effectiveFrom: "asc" },
  });
  return rows.map((r) => ({
    effectiveFrom: r.effectiveFrom,
    creemFeeBasisPoints: r.creemFeeBasisPoints,
    creemFeeFixedMicroUsd: r.creemFeeFixedMicroUsd,
    storageMicroUsdPerGb: r.storageMicroUsdPerGb,
    cloudinaryMicroUsdPerCredit: r.cloudinaryMicroUsdPerCredit,
    createdAt: r.updatedAt,
  }));
}

/** The settings in force in `month` among `rows` (the code defaults when none). */
export function settingsIn(
  rows: CostSettingRow[],
  month: string
): SettingsForMonth {
  return inForce(rows, month) ?? { ...DEFAULT_COST_SETTINGS };
}

export type CostSettingsInput = {
  effectiveFrom: string;
  /** Percent as typed ("3.9"). */
  creemFeePercent: string;
  /** USD per payment ("0.40"). */
  creemFeeFixedUsd: string;
  /** USD per GB-month, empty = none. */
  storageUsdPerGb?: string;
  /** USD per Cloudinary credit, empty = none. */
  cloudinaryUsdPerCredit?: string;
  reason: string;
};

/** Saves the settings in force from a month on (replacing that month's row; earlier rows stay as history). */
export async function saveCostSettings(
  actor: Actor,
  input: CostSettingsInput
): Promise<void> {
  await authorize(actor, "costs.manage", {
    action: "cost_settings.updated",
    targetType: "cost_settings",
    targetId: input.effectiveFrom,
  });
  const why = reasonOf(input.reason, true);
  if (!isMonth(input.effectiveFrom))
    throw new Refused("invalid", "Choose the first month.");
  const bps = parsePercentToBasisPoints(input.creemFeePercent);
  if (bps === null)
    throw new Refused("invalid", "The fee rate is a percent, e.g. 3.9.");
  const fixed = parseUsdToMicro(input.creemFeeFixedUsd);
  if (fixed === null)
    throw new Refused("invalid", "The fixed fee is in USD, e.g. 0.40.");
  const optional = (raw: string | undefined, label: string) => {
    if (!raw?.trim()) return null;
    const v = parseUsdToMicro(raw);
    if (v === null)
      throw new Refused("invalid", `${label} is in USD, e.g. 0.02.`);
    return v;
  };
  const storage = optional(input.storageUsdPerGb, "The storage rate");
  const perCredit = optional(
    input.cloudinaryUsdPerCredit,
    "The Cloudinary credit price"
  );
  const data = {
    creemFeeBasisPoints: bps,
    creemFeeFixedMicroUsd: fixed,
    storageMicroUsdPerGb: storage,
    cloudinaryMicroUsdPerCredit: perCredit,
    createdById: actor.id,
  };
  await db.$transaction(async (tx) => {
    await tx.costSetting.upsert({
      where: { effectiveFrom: input.effectiveFrom },
      create: { effectiveFrom: input.effectiveFrom, ...data },
      update: data,
    });
    await audit(
      {
        adminId: actor.id,
        action: "cost_settings.updated",
        permission: "costs.manage",
        targetType: "cost_settings",
        targetId: input.effectiveFrom,
        reason: why,
        metadata: {
          creemFeeBasisPoints: bps,
          creemFeeFixedMicroUsd: Number(fixed),
          storageMicroUsdPerGb: storage === null ? null : Number(storage),
          cloudinaryMicroUsdPerCredit:
            perCredit === null ? null : Number(perCredit),
        },
        result: "ok",
        requestId: actor.requestId,
        ip: actor.ip,
      },
      tx
    );
  });
}

// ── Budgets ─────────────────────────────────────────────────────────────────

export type BudgetRow = {
  vendorId: string;
  effectiveFrom: string;
  amountMicroUsd: bigint | null;
};

export async function listBudgets(): Promise<BudgetRow[]> {
  return db.vendorBudget.findMany({
    orderBy: { effectiveFrom: "asc" },
    select: { vendorId: true, effectiveFrom: true, amountMicroUsd: true },
  });
}

export function budgetIn(
  rows: BudgetRow[],
  vendor: string,
  month: string
): bigint | null {
  return (
    inForce(
      rows.filter((r) => r.vendorId === vendor),
      month
    )?.amountMicroUsd ?? null
  );
}

export type SetVendorBudgetResult = {
  klecxSync: "not_applicable" | "synced" | "failed";
  klecxError?: KlecxErrorView;
};

/**
 * A vendor's monthly budget from `effectiveFrom` on; an empty amount removes
 * it from that month. When `vendor === "ai_provider"`, the active budget for
 * the current UTC month is also pushed to Klecx (`PUT /api/v1/admin/costs/budget`)
 * so `budget_exceeded` alerts stay up to date.
 */
export async function setVendorBudget(
  actor: Actor,
  input: {
    vendor: string;
    effectiveFrom: string;
    amountUsd: string;
    reason: string;
    now?: Date;
  }
): Promise<SetVendorBudgetResult> {
  await authorize(actor, "costs.manage", {
    action: "vendor_budget.updated",
    targetType: "vendor",
    targetId: input.vendor,
  });
  const why = reasonOf(input.reason, true);
  if (!isVendorKey(input.vendor))
    throw new Refused("invalid", "Unknown vendor.");
  if (!isMonth(input.effectiveFrom))
    throw new Refused("invalid", "Choose the first month.");
  let amount: bigint | null = null;
  if (input.amountUsd.trim()) {
    amount = parseUsdToMicro(input.amountUsd);
    if (amount === null)
      throw new Refused("invalid", "Enter the budget in USD, e.g. 200.");
  }
  await db.$transaction(async (tx) => {
    await tx.vendorBudget.upsert({
      where: {
        vendorId_effectiveFrom: {
          vendorId: input.vendor,
          effectiveFrom: input.effectiveFrom,
        },
      },
      create: {
        vendorId: input.vendor,
        effectiveFrom: input.effectiveFrom,
        amountMicroUsd: amount,
        createdById: actor.id,
      },
      update: { amountMicroUsd: amount, createdById: actor.id },
    });
    await audit(
      {
        adminId: actor.id,
        action: "vendor_budget.updated",
        permission: "costs.manage",
        targetType: "vendor",
        targetId: input.vendor,
        reason: why,
        metadata: {
          effectiveFrom: input.effectiveFrom,
          amountMicroUsd: amount === null ? null : Number(amount),
        },
        result: "ok",
        requestId: actor.requestId,
        ip: actor.ip,
      },
      tx
    );
  });

  if (input.vendor !== "ai_provider") {
    return { klecxSync: "not_applicable" };
  }

  const currentMonth = monthOf(input.now ?? new Date());
  const allBudgets = await listBudgets();
  const activeMicro = budgetIn(allBudgets, "ai_provider", currentMonth);
  const payload = {
    monthlyAiBudgetMicroUsd: activeMicro === null ? null : Number(activeMicro),
  };

  try {
    const klecx = await klecxFor(actor);
    await klecx.put("/api/v1/admin/costs/budget", payload, klecxAiBudgetSchema, {
      idempotencyKey: `ai-budget-${randomUUID()}`,
      reason: why ?? undefined,
      audit: {
        action: "cost_budget.synced_to_klecx",
        targetType: "vendor",
        targetId: "ai_provider",
        metadata: {
          month: currentMonth,
          amountMicroUsd: payload.monthlyAiBudgetMicroUsd,
        },
      },
    });
    return { klecxSync: "synced" };
  } catch (err) {
    if (err instanceof KlecxError) {
      return { klecxSync: "failed", klecxError: err.toView() };
    }
    throw err;
  }
}
