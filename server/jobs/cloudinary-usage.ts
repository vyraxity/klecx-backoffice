import "server-only";
import { db } from "@/server/db/client";
import { audit } from "@/server/audit";
import { errInfo, log } from "@/server/log";
import {
  CloudinaryUsageError,
  fetchCloudinaryUsage,
  type CloudinaryUsage,
} from "@/server/cloudinary/usage";
import { listCostSettings, settingsIn } from "@/server/services/cost-entries";
import { storageEstimate, type SettingsForMonth } from "@/lib/costs/pnl";
import { monthOf } from "@/lib/costs/months";

/**
 * The daily Cloudinary usage job (guide Step 3.4). Reads Cloudinary's usage,
 * keeps the day's numbers in `cloudinary_usage_daily`, and writes the month's
 * Cloudinary **estimate** (one `cost_entries` row with source
 * `cloudinary_usage`, updated every day):
 *
 * - credits used × the "USD per Cloudinary credit" setting, when set;
 * - else Cloudinary's reported storage × the storage $/GB setting, when set;
 * - else no estimate (the numbers are still kept; the P&L then falls back to
 *   Klecx's stored bytes × $/GB, or shows the vendor as missing).
 *
 * Idempotent: running it twice a day rewrites the same rows. Run by Vercel Cron
 * (`vercel.json` → `/api/cron/cloudinary-usage`) and by "Fetch usage now" on
 * the Cloudinary vendor page.
 */

export type CloudinaryJobResult =
  | { status: "skipped"; reason: "not_configured" }
  | {
      status: "failed";
      reason: CloudinaryUsageError["code"];
      httpStatus: number | null;
    }
  | {
      status: "ok";
      day: string;
      month: string;
      estimateMicroUsd: number | null;
      basis: "credits" | "storage" | null;
    };

export function cloudinaryEstimate(
  usage: Pick<CloudinaryUsage, "creditsUsed" | "storageBytes">,
  s: Pick<
    SettingsForMonth,
    "cloudinaryMicroUsdPerCredit" | "storageMicroUsdPerGb"
  >
): { amount: bigint; basis: "credits" | "storage" } | null {
  if (s.cloudinaryMicroUsdPerCredit !== null && usage.creditsUsed !== null) {
    const microCredits = BigInt(Math.round(usage.creditsUsed * 1_000_000));
    return {
      amount:
        (microCredits * s.cloudinaryMicroUsdPerCredit + 500_000n) / 1_000_000n,
      basis: "credits",
    };
  }
  const storage = storageEstimate(usage.storageBytes, s.storageMicroUsdPerGb);
  return storage === null ? null : { amount: storage, basis: "storage" };
}

export async function runCloudinaryUsageJob(
  opts: { now?: Date; adminId?: string | null; requestId?: string | null } = {}
): Promise<CloudinaryJobResult> {
  const now = opts.now ?? new Date();
  const dayStr = now.toISOString().slice(0, 10);
  const month = monthOf(now);
  let usage: CloudinaryUsage;
  try {
    usage = await fetchCloudinaryUsage();
  } catch (err) {
    if (err instanceof CloudinaryUsageError) {
      if (err.code === "not_configured")
        return { status: "skipped", reason: "not_configured" };
      log.warn(
        { code: err.code, status: err.status },
        "cloudinary_usage_failed"
      );
      await audit({
        adminId: opts.adminId ?? null,
        action: "cost.cloudinary_usage_recorded",
        targetType: "vendor",
        targetId: "cloudinary",
        metadata: { error: err.code, httpStatus: err.status },
        result: "error",
        requestId: opts.requestId ?? null,
      });
      return { status: "failed", reason: err.code, httpStatus: err.status };
    }
    log.error({ err: errInfo(err) }, "cloudinary_usage_failed");
    throw err;
  }

  const settings = settingsIn(await listCostSettings(), month);
  const estimate = cloudinaryEstimate(usage, settings);
  const day = new Date(`${dayStr}T00:00:00.000Z`);
  const row = {
    plan: usage.plan,
    creditsUsed: usage.creditsUsed,
    creditsLimit: usage.creditsLimit,
    storageBytes: usage.storageBytes,
    bandwidthBytes: usage.bandwidthBytes,
    transformations: usage.transformations,
    objects: usage.objects,
    fetchedAt: now,
  };
  await db.$transaction(async (tx) => {
    await tx.cloudinaryUsageDaily.upsert({
      where: { day },
      create: { day, ...row },
      update: row,
    });
    const existing = await tx.costEntry.findFirst({
      where: {
        vendorId: "cloudinary",
        month,
        source: "cloudinary_usage",
        removedAt: null,
      },
      select: { id: true },
    });
    if (estimate) {
      const note = `From Cloudinary's usage on ${dayStr} (${estimate.basis === "credits" ? "credits × price per credit" : "storage × $/GB"}).`;
      if (existing)
        await tx.costEntry.update({
          where: { id: existing.id },
          data: { amountMicroUsd: estimate.amount, note },
        });
      else
        await tx.costEntry.create({
          data: {
            vendorId: "cloudinary",
            month,
            kind: "estimate",
            source: "cloudinary_usage",
            amountMicroUsd: estimate.amount,
            note,
          },
        });
    } else if (existing) {
      // The rates were removed: no estimate from usage any more.
      await tx.costEntry.update({
        where: { id: existing.id },
        data: { removedAt: now },
      });
    }
    await audit(
      {
        adminId: opts.adminId ?? null,
        action: "cost.cloudinary_usage_recorded",
        permission: opts.adminId ? "costs.manage" : null,
        targetType: "vendor",
        targetId: "cloudinary",
        metadata: {
          day: dayStr,
          estimateMicroUsd: estimate ? Number(estimate.amount) : null,
          basis: estimate?.basis ?? null,
        },
        result: "ok",
        requestId: opts.requestId ?? null,
      },
      tx
    );
  });
  return {
    status: "ok",
    day: dayStr,
    month,
    estimateMicroUsd: estimate ? Number(estimate.amount) : null,
    basis: estimate?.basis ?? null,
  };
}

/** The latest recorded day of each month (the Cloudinary vendor page). */
export async function recentCloudinaryUsage(limit = 60) {
  return db.cloudinaryUsageDaily.findMany({
    orderBy: { day: "desc" },
    take: limit,
  });
}
