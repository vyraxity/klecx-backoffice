import type { Metadata } from "next";
import Link from "next/link";
import { actorFor, requirePermission } from "@/server/authz/permissions";
import { klecxResult } from "@/server/klecx/page-result";
import { getAlertThresholds } from "@/server/services/alerts";
import { THRESHOLD_FIELDS, fieldValue } from "@/lib/alerts/thresholds";
import { DateTime, PageHeader } from "@/components/shared";
import { KlecxErrorBox } from "@/components/people/klecx-error";
import { ThresholdForm } from "@/components/alerts/threshold-form";
import { buttonVariants } from "@/components/ui/button";

export const metadata: Metadata = { title: "Alert thresholds" };

/**
 * Operations → Alerts → **Thresholds** (guide Step 6.3, `alerts.read`; saving
 * needs `alerts.manage`): Klecx's `monitoring_settings` over its code
 * defaults (Step 3.5). The monthly AI budget is set in Costs → Budgets.
 */
export default async function AlertThresholdsPage() {
  const { access } = await requirePermission("alerts.read");
  const actor = await actorFor();
  const res = await klecxResult(() => getAlertThresholds(actor));
  const toShown = (v: Parameters<typeof fieldValue>[0]) => Object.fromEntries(THRESHOLD_FIELDS.map((f) => [f.key, fieldValue(v, f)]));

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Alert thresholds"
        description="When Klecx's checks raise an alert. Changes apply from the next run of the checks."
        actions={
          <Link href="/operations/alerts" className={buttonVariants({ variant: "ghost", size: "sm" })}>
            Back to alerts
          </Link>
        }
      />
      {res.error ? (
        <KlecxErrorBox error={res.error} />
      ) : (
        <>
          <p className="text-muted-foreground text-sm">
            {res.data.updatedAt ? (
              <>
                Last changed <DateTime value={res.data.updatedAt} />.{" "}
              </>
            ) : (
              "All values are Klecx's defaults. "
            )}
            The monthly AI budget is set in{" "}
            {access.permissions.has("costs.manage") ? (
              <Link href="/costs/budgets" className="underline underline-offset-2">
                Costs → Budgets
              </Link>
            ) : (
              "Costs → Budgets"
            )}
            .
          </p>
          <ThresholdForm
            current={toShown(res.data.thresholds)}
            defaults={toShown(res.data.defaults)}
            canEdit={access.permissions.has("alerts.manage")}
          />
        </>
      )}
    </div>
  );
}
