"use client";

import { useState } from "react";
import Link from "next/link";
import { History, Lock, PauseCircle, PlayCircle, Power, PowerOff, ShieldAlert } from "lucide-react";
import { setFeatureSwitchAction } from "@/app/(console)/operations/features/actions";
import type { ActionResult } from "@/server/authz/actions";
import type { KlecxFeatureState } from "@/lib/schemas/klecx/features";
import type {
  FeatureSwitchActorInfo,
  FeatureSwitchView,
  SetFeatureSwitchInput,
} from "@/server/services/features";
import { featureSwitchMeta, isDefaultOff } from "@/lib/features/catalog";
import { featureSwitchesPath } from "@/lib/routes/operations";
import { Button } from "@/components/ui/button";
import { Can } from "@/components/permissions/can";
import { useAdminAction } from "@/components/admin/use-admin-action";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { DateTime } from "@/components/shared/date-time";
import { StatusBadge } from "@/components/shared/status-badge";
import { cn } from "@/lib/utils";

type PendingChange = {
  key: string;
  nextEnabled: boolean;
  idempotencyKey: string;
};

export function formatFeatureActor(by: FeatureSwitchActorInfo): string {
  if (by.adminName && by.adminEmail) return `${by.adminName} (${by.adminEmail})`;
  if (by.adminName) return by.adminName;
  if (by.adminEmail) return by.adminEmail;
  if (by.adminId) return by.adminId;
  if (by.userId) return `Klecx admin (${by.userId})`;
  return "Unknown";
}

function makeIdempotencyKey(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return `feat-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export type FeatureSwitchesPanelProps = {
  switches: readonly FeatureSwitchView[];
  activeHistorySwitch?: string | null;
  /** Tests: inject a custom action handler. */
  onSetFeature?: (
    input: SetFeatureSwitchInput
  ) => Promise<ActionResult<KlecxFeatureState>>;
};

/**
 * Interactive list of Klecx runtime feature switches (Step 6.1):
 * - Prominent AI kill switch card at the top;
 * - Table/cards for the remaining switches with state, env-override status,
 *   pause reason, since timestamp, and who paused it;
 * - Pause/resume confirmation dialog with required reason, typed confirmation
 *   (`"pause ai"` / `"pause signups"`), and automatic step-up TOTP retry;
 * - a switch that is off by default (`imageGeneration`) is turned on and off
 *   instead (typed `"turn on images"` and step-up to turn it on).
 */
export function FeatureSwitchesPanel({
  switches,
  activeHistorySwitch = null,
  onSetFeature = setFeatureSwitchAction,
}: FeatureSwitchesPanelProps) {
  const action = useAdminAction<KlecxFeatureState>();
  const [dialog, setDialog] = useState<PendingChange | null>(null);

  const killSwitch = switches.find((s) => s.key === "ai") ?? null;
  const otherSwitches = switches.filter((s) => s.key !== "ai");

  function openChange(key: string, nextEnabled: boolean) {
    action.setError(null);
    setDialog({
      key,
      nextEnabled,
      idempotencyKey: makeIdempotencyKey(),
    });
  }

  const dialogMeta = dialog ? featureSwitchMeta(dialog.key) : null;
  const dialogSwitch = dialog ? switches.find((s) => s.key === dialog.key) : undefined;
  const dialogDefaultOff = dialog ? isDefaultOff(dialog.key, dialogSwitch?.defaultEnabled) : false;
  const dialogPhrase = dialog
    ? dialog.nextEnabled
      ? dialogMeta?.turnOnConfirmPhrase
      : dialogMeta?.pauseConfirmPhrase
    : undefined;

  return (
    <div className="space-y-6">
      {killSwitch ? (
        <section
          aria-labelledby="kill-switch-heading"
          className={cn(
            "rounded-lg border p-4 sm:p-5",
            killSwitch.paused && !killSwitch.disabledByEnv
              ? "border-danger/40 bg-danger/5"
              : "bg-card"
          )}
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <ShieldAlert
                  aria-hidden="true"
                  className={cn(
                    "h-5 w-5 shrink-0",
                    killSwitch.paused && !killSwitch.disabledByEnv
                      ? "text-danger"
                      : "text-muted-foreground"
                  )}
                />
                <h2
                  id="kill-switch-heading"
                  className="text-base font-semibold"
                >
                  {featureSwitchMeta(killSwitch.key).label}
                </h2>
                <code className="bg-muted text-muted-foreground rounded px-1.5 py-0.5 font-mono text-xs">
                  {killSwitch.key}
                </code>
                <SwitchStatusBadge sw={killSwitch} />
              </div>

              <p className="text-muted-foreground text-sm">
                {featureSwitchMeta(killSwitch.key).description}
              </p>

              <SwitchDetails sw={killSwitch} />
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <Link
                href={`${featureSwitchesPath(killSwitch.key)}#history`}
                className={cn(
                  "hover:bg-muted inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors",
                  activeHistorySwitch === killSwitch.key
                    ? "bg-muted border-foreground/30"
                    : "bg-background"
                )}
              >
                <History aria-hidden="true" className="h-3.5 w-3.5" />
                History
              </Link>
              <SwitchActionButton sw={killSwitch} onOpen={openChange} />
            </div>
          </div>
        </section>
      ) : null}

      <section aria-labelledby="switches-heading" className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 id="switches-heading" className="text-base font-semibold">
            Feature switches
          </h2>
          <p className="text-muted-foreground text-xs">
            Pausing <code>ai</code> or <code>signups</code>, or turning on{" "}
            <code>imageGeneration</code>, requires step-up and typed confirmation.
          </p>
        </div>

        <div className="bg-card overflow-x-auto rounded-lg border">
          <table className="w-full min-w-[44rem] border-collapse text-left text-sm">
            <thead>
              <tr className="bg-muted/40 text-muted-foreground border-b text-xs font-medium tracking-wide uppercase">
                <th scope="col" className="px-4 py-3">
                  Switch
                </th>
                <th scope="col" className="px-4 py-3">
                  State
                </th>
                <th scope="col" className="px-4 py-3">
                  Details
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {otherSwitches.map((sw) => {
                const meta = featureSwitchMeta(sw.key);
                return (
                  <tr key={sw.key} className="align-top">
                    <td className="max-w-xs px-4 py-3.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-medium">{meta.label}</span>
                        <code className="bg-muted text-muted-foreground rounded px-1.5 py-0.5 font-mono text-xs">
                          {sw.key}
                        </code>
                      </div>
                      <p className="text-muted-foreground mt-1 text-xs leading-relaxed">
                        {meta.description}
                      </p>
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <SwitchStatusBadge sw={sw} />
                    </td>
                    <td className="px-4 py-3.5 text-xs">
                      <SwitchDetails sw={sw} compact />
                    </td>
                    <td className="px-4 py-3.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-2">
                        <Link
                          href={`${featureSwitchesPath(sw.key)}#history`}
                          className={cn(
                            "hover:bg-muted inline-flex h-8 items-center gap-1 rounded-md border px-2.5 text-xs font-medium transition-colors",
                            activeHistorySwitch === sw.key
                              ? "bg-muted border-foreground/30"
                              : "bg-background"
                          )}
                        >
                          <History aria-hidden="true" className="h-3.5 w-3.5" />
                          History
                        </Link>
                        <SwitchActionButton sw={sw} onOpen={openChange} />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <ConfirmDialog
        open={dialog !== null}
        onOpenChange={(open) => {
          if (!open) {
            setDialog(null);
            action.setError(null);
          }
        }}
        title={
          dialog && dialogMeta
            ? dialogDefaultOff
              ? dialog.nextEnabled
                ? `Turn on ${dialogMeta.label}?`
                : `Turn off ${dialogMeta.label}?`
              : dialog.nextEnabled
                ? `Resume ${dialogMeta.label}?`
                : `Pause ${dialogMeta.label}?`
            : ""
        }
        target={dialog && dialogMeta ? `${dialog.key} — ${dialogMeta.label}` : ""}
        effect={
          dialog && dialogMeta
            ? dialog.nextEnabled
              ? dialogMeta.resumeEffect
              : dialogMeta.pauseEffect
            : ""
        }
        requireReason
        confirmPhrase={dialogPhrase}
        tone={dialog?.nextEnabled ? "default" : "danger"}
        confirmLabel={
          dialog
            ? dialogDefaultOff
              ? dialog.nextEnabled
                ? "Turn on"
                : "Turn off"
              : dialog.nextEnabled
                ? "Resume switch"
                : dialog.key === "ai"
                  ? "Pause AI"
                  : "Pause switch"
            : "Confirm"
        }
        pending={action.pending}
        error={action.error}
        onConfirm={(reason) => {
          if (!dialog) return;
          action.run(
            () =>
              onSetFeature({
                key: dialog.key,
                enabled: dialog.nextEnabled,
                reason,
                confirmPhrase: dialogPhrase,
                idempotencyKey: dialog.idempotencyKey,
              }),
            () => {
              setDialog(null);
            }
          );
        }}
      />

      {/* Rendered after ConfirmDialog so the step-up modal stacks above it. */}
      {action.dialog}
    </div>
  );
}

function SwitchStatusBadge({ sw }: { sw: FeatureSwitchView }) {
  const meta = featureSwitchMeta(sw.key);
  if (sw.disabledByEnv) {
    return (
      <StatusBadge tone="neutral" dot>
        Off by env
      </StatusBadge>
    );
  }
  if (sw.paused) {
    return (
      <StatusBadge tone={meta.highImpactPause ? "danger" : "warning"} dot>
        Paused
      </StatusBadge>
    );
  }
  if (!sw.enabled) {
    return (
      <StatusBadge tone="neutral" dot>
        Off
      </StatusBadge>
    );
  }
  return (
    <StatusBadge tone="success" dot>
      On
    </StatusBadge>
  );
}

function SwitchDetails({
  sw,
  compact = false,
}: {
  sw: FeatureSwitchView;
  compact?: boolean;
}) {
  if (sw.disabledByEnv) {
    return (
      <div className="space-y-1.5">
        <p className="text-muted-foreground flex items-start gap-1.5 text-xs">
          <Lock aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            Off by environment variable (<code>DISABLED_FEATURES</code>) —
            can&apos;t be changed here. Update the variable in Klecx and
            redeploy.
          </span>
        </p>
        {sw.paused ? <PauseMetadata paused={sw.paused} compact={compact} /> : null}
      </div>
    );
  }

  if (sw.paused) {
    return <PauseMetadata paused={sw.paused} compact={compact} />;
  }

  if (sw.turnedOn) {
    return <PauseMetadata paused={sw.turnedOn} compact={compact} />;
  }

  if (!sw.enabled) {
    return (
      <span className="text-muted-foreground text-xs">Off by default</span>
    );
  }

  return (
    <span className="text-muted-foreground text-xs">Running normally</span>
  );
}

function PauseMetadata({
  paused,
  compact,
}: {
  paused: NonNullable<FeatureSwitchView["paused"] | FeatureSwitchView["turnedOn"]>;
  compact: boolean;
}) {
  return (
    <dl
      className={cn(
        "text-xs",
        compact
          ? "space-y-1"
          : "grid grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-[auto_1fr]"
      )}
    >
      <div className={compact ? "flex gap-1.5" : "contents"}>
        <dt className="text-muted-foreground font-medium">Reason:</dt>
        <dd className="break-words">{paused.reason ?? "No reason recorded"}</dd>
      </div>
      <div className={compact ? "flex gap-1.5" : "contents"}>
        <dt className="text-muted-foreground font-medium">Since:</dt>
        <dd>
          <DateTime value={paused.since} />
        </dd>
      </div>
      <div className={compact ? "flex gap-1.5" : "contents"}>
        <dt className="text-muted-foreground font-medium">By:</dt>
        <dd className="break-all">{formatFeatureActor(paused.by)}</dd>
      </div>
    </dl>
  );
}

function SwitchActionButton({
  sw,
  onOpen,
}: {
  sw: FeatureSwitchView;
  onOpen: (key: string, nextEnabled: boolean) => void;
}) {
  const meta = featureSwitchMeta(sw.key);
  if (sw.disabledByEnv) {
    return null;
  }

  if (isDefaultOff(sw.key, sw.defaultEnabled)) {
    return (
      <Can permission="features.manage">
        {sw.enabled ? (
          <Button type="button" size="sm" variant="outline" onClick={() => onOpen(sw.key, false)}>
            <PowerOff aria-hidden="true" className="h-3.5 w-3.5" />
            Turn off
          </Button>
        ) : (
          <Button
            type="button"
            size="sm"
            variant={meta.highImpactTurnOn ? "danger" : "default"}
            onClick={() => onOpen(sw.key, true)}
          >
            <Power aria-hidden="true" className="h-3.5 w-3.5" />
            Turn on
          </Button>
        )}
      </Can>
    );
  }

  return (
    <Can permission="features.manage">
      {sw.paused ? (
        <Button
          type="button"
          size="sm"
          variant="default"
          onClick={() => onOpen(sw.key, true)}
        >
          <PlayCircle aria-hidden="true" className="h-3.5 w-3.5" />
          Resume
        </Button>
      ) : (
        <Button
          type="button"
          size="sm"
          variant={meta.highImpactPause ? "danger" : "outline"}
          onClick={() => onOpen(sw.key, false)}
        >
          <PauseCircle aria-hidden="true" className="h-3.5 w-3.5" />
          Pause
        </Button>
      )}
    </Can>
  );
}
