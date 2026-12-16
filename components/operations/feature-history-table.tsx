"use client";

import type { KlecxErrorView } from "@/server/klecx/client";
import type { FeatureHistoryItemView } from "@/server/services/features";
import {
  FEATURE_SWITCH_CATALOG,
  featureSwitchMeta,
  isDefaultOff,
  isHighImpactPause,
} from "@/lib/features/catalog";
import {
  DataTable,
  type DataTableColumn,
  type DataTableFilter,
} from "@/components/shared/data-table";
import { DateTime } from "@/components/shared/date-time";
import { EmptyState } from "@/components/shared/empty-state";
import { StatusBadge } from "@/components/shared/status-badge";
import { formatFeatureActor } from "@/components/operations/feature-switches-panel";

export type FeatureHistoryTableProps = {
  items: readonly FeatureHistoryItemView[];
  cursor: string | null;
  nextCursor: string | null;
  activeSwitch: string | null;
  error: KlecxErrorView | null;
};

const FILTERS: readonly DataTableFilter[] = [
  {
    type: "select",
    name: "switch",
    label: "Switch",
    allLabel: "All switches",
    options: FEATURE_SWITCH_CATALOG.map((f) => ({
      value: f.key,
      label: `${f.label} (${f.key})`,
    })),
  },
];

const COLUMNS: readonly DataTableColumn<FeatureHistoryItemView>[] = [
  {
    id: "time",
    header: "Time",
    cell: (row) => <DateTime value={row.createdAt} />,
    cellClassName: "whitespace-nowrap",
  },
  {
    id: "switch",
    header: "Switch",
    cell: (row) => {
      const meta = featureSwitchMeta(row.key);
      return (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-medium">{meta.label}</span>
          <code className="bg-muted text-muted-foreground rounded px-1.5 py-0.5 font-mono text-xs">
            {row.key}
          </code>
        </div>
      );
    },
  },
  {
    id: "action",
    header: "Action",
    cell: (row) =>
      row.action === "FEATURE_PAUSED" ? (
        <StatusBadge
          tone={isHighImpactPause(row.key) ? "danger" : "warning"}
          dot
        >
          {isDefaultOff(row.key) ? "Turned off" : "Paused"}
        </StatusBadge>
      ) : (
        <StatusBadge tone="success" dot>
          {isDefaultOff(row.key) ? "Turned on" : "Resumed"}
        </StatusBadge>
      ),
    cellClassName: "whitespace-nowrap",
  },
  {
    id: "reason",
    header: "Reason",
    cell: (row) =>
      row.reason ? (
        <span className="break-words">{row.reason}</span>
      ) : (
        <span className="text-muted-foreground">—</span>
      ),
  },
  {
    id: "by",
    header: "By",
    cell: (row) => (
      <span className="break-all">{formatFeatureActor(row.by)}</span>
    ),
  },
];

/**
 * Switch pause/resume history from Klecx's `audit_logs` (`FEATURE_PAUSED` /
 * `FEATURE_RESUMED`), filterable by switch key with URL-synced cursor pagination.
 */
export function FeatureHistoryTable({
  items,
  cursor,
  nextCursor,
  activeSwitch,
  error,
}: FeatureHistoryTableProps) {
  return (
    <DataTable
      caption="Feature switch change history from Klecx audit logs"
      columns={COLUMNS}
      rows={items}
      rowKey={(r) => r.id}
      filters={FILTERS}
      pagination={{
        cursor,
        nextCursor,
        firstLabel: "Newest",
        nextLabel: "Older",
      }}
      error={
        error
          ? {
              message: error.message,
              requestId: error.requestId,
            }
          : null
      }
      empty={
        <EmptyState
          title="No switch changes recorded"
          description={
            activeSwitch
              ? `No pause or resume entries found in Klecx's audit log for "${activeSwitch}".`
              : "No feature switch pauses or resumes have been recorded in Klecx's audit log yet."
          }
        />
      }
    />
  );
}
