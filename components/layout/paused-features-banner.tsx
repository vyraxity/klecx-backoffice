import Link from "next/link";
import { AlertTriangle, ShieldAlert } from "lucide-react";
import { featureSwitchMeta, isHighImpactPause } from "@/lib/features/catalog";
import { FEATURE_SWITCHES_PATH } from "@/lib/routes/operations";
import { cn } from "@/lib/utils";

export type PausedBannerSwitch = {
  key: string;
  reason: string | null;
  since: string;
};

/**
 * Top-bar alert banner shown across the backoffice whenever one or more Klecx
 * feature switches are paused at runtime (guide Step 6.1).
 */
export function PausedFeaturesBanner({
  paused,
}: {
  paused: readonly PausedBannerSwitch[];
}) {
  if (paused.length === 0) return null;

  const hasCritical = paused.some((p) => isHighImpactPause(p.key));
  const aiPaused = paused.some((p) => p.key === "ai");
  const Icon = hasCritical ? ShieldAlert : AlertTriangle;

  const summary = (() => {
    if (paused.length === 1) {
      const only = paused[0]!;
      const label = featureSwitchMeta(only.key).label;
      return only.reason
        ? `${label} is paused — ${only.reason}`
        : `${label} is paused`;
    }
    const labels = paused.map((p) => featureSwitchMeta(p.key).label);
    return `${paused.length} feature switches paused: ${labels.join(", ")}`;
  })();

  return (
    <div
      role={aiPaused ? "alert" : "status"}
      data-testid="paused-features-banner"
      className={cn(
        "flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2 text-sm sm:px-6",
        hasCritical
          ? "border-danger/30 bg-danger/10 text-danger"
          : "border-warning/30 bg-warning/10 text-warning"
      )}
    >
      <div className="flex min-w-0 items-center gap-2">
        <Icon aria-hidden="true" className="h-4 w-4 shrink-0" />
        <p className="min-w-0 truncate font-medium" title={summary}>
          {summary}
        </p>
      </div>
      <Link
        href={FEATURE_SWITCHES_PATH}
        className="shrink-0 text-xs font-semibold underline underline-offset-4 hover:opacity-80"
      >
        Manage switches
      </Link>
    </div>
  );
}
