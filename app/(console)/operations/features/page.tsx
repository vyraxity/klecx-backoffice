import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import {
  actorFromSession,
  requirePermission,
} from "@/server/authz/permissions";
import { loadFeatureSwitchesPage } from "@/server/services/features";
import { isKnownFeatureSwitch } from "@/lib/features/catalog";
import { FEATURE_SWITCHES_PATH } from "@/lib/routes/operations";
import { PageHeader } from "@/components/shared/page-header";
import { ErrorState } from "@/components/shared/error-state";
import { FeatureSwitchesPanel } from "@/components/operations/feature-switches-panel";
import { FeatureHistoryTable } from "@/components/operations/feature-history-table";

export const metadata: Metadata = { title: "Feature switches" };

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Operations → Feature switches (`features.read` to view, `features.manage` to
 * pause/resume; Step 6.1, `ADMIN_CONSOLE.md` §25).
 */
export default async function FeatureSwitchesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { admin, access } = await requirePermission("features.read");
  const actor = await actorFromSession(admin, await headers());
  const params = await searchParams;
  const rawSwitch = firstParam(params.switch);
  const activeSwitch =
    rawSwitch && isKnownFeatureSwitch(rawSwitch) ? rawSwitch : null;
  const cursor = firstParam(params.cursor) ?? null;

  const data = await loadFeatureSwitchesPage(actor, {
    switchKey: activeSwitch ?? undefined,
    cursor: cursor ?? undefined,
  });

  const canCheckConnection = access.permissions.has("settings.manage");

  return (
    <div className="mx-auto max-w-5xl space-y-8 p-4 sm:p-6">
      <PageHeader
        breadcrumbs={[
          { label: "Operations" },
          { label: "Feature switches" },
        ]}
        title="Feature switches"
        description="Pause or resume Klecx features at runtime without a redeploy. Runtime pauses apply within 10 seconds on Klecx servers and update the app within a minute."
        actions={
          <Link
            href={
              activeSwitch
                ? `${FEATURE_SWITCHES_PATH}?switch=${encodeURIComponent(activeSwitch)}`
                : FEATURE_SWITCHES_PATH
            }
            prefetch={false}
            className="bg-card hover:bg-muted inline-flex h-9 items-center rounded-md border px-3 text-sm font-medium"
          >
            Refresh
          </Link>
        }
      />

      {data.switchesError ? (
        <ErrorState
          title="Could not load feature switches from Klecx"
          message={data.switchesError.message}
          requestId={data.switchesError.requestId}
          action={
            canCheckConnection ? (
              <Link
                href="/admin/connection"
                className="bg-card hover:bg-muted inline-flex h-8 items-center rounded-md border px-3 text-xs font-medium"
              >
                Check connection
              </Link>
            ) : undefined
          }
        />
      ) : data.switches ? (
        <FeatureSwitchesPanel
          switches={data.switches}
          activeHistorySwitch={activeSwitch}
        />
      ) : null}

      <section
        id="history"
        aria-labelledby="history-heading"
        className="space-y-3"
      >
        <div>
          <h2 id="history-heading" className="text-base font-semibold">
            Switch history
          </h2>
          <p className="text-muted-foreground text-xs">
            Pause and resume events recorded in Klecx&apos;s{" "}
            <code>audit_logs</code> (<code>FEATURE_PAUSED</code> /{" "}
            <code>FEATURE_RESUMED</code>).
          </p>
        </div>

        <FeatureHistoryTable
          items={data.history?.items ?? []}
          cursor={cursor}
          nextCursor={data.history?.nextCursor ?? null}
          activeSwitch={activeSwitch}
          error={data.historyError}
        />
      </section>
    </div>
  );
}
