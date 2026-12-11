import { StatusBadge } from "@/components/shared";

/** Deleted, suspended, credits frozen, disputed — or "Active". */
export function PersonStatusBadges({
  status,
}: {
  status: {
    deleted: boolean;
    suspended: boolean;
    creditsFrozen: boolean;
    disputed: boolean;
  };
}) {
  const badges = [
    status.deleted && (
      <StatusBadge key="deleted" tone="danger">
        Deleted
      </StatusBadge>
    ),
    status.suspended && (
      <StatusBadge key="suspended" tone="danger">
        Suspended
      </StatusBadge>
    ),
    status.creditsFrozen && (
      <StatusBadge key="frozen" tone="warning">
        Credits frozen
      </StatusBadge>
    ),
    status.disputed && (
      <StatusBadge key="disputed" tone="warning">
        Disputed
      </StatusBadge>
    ),
  ].filter(Boolean);
  return (
    <span className="flex flex-wrap gap-1">
      {badges.length ? (
        badges
      ) : (
        <StatusBadge tone="success">Active</StatusBadge>
      )}
    </span>
  );
}
