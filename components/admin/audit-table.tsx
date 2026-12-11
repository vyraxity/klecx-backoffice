import Link from "next/link";
import type { AuditRow } from "@/server/services/audit-log";
import { DateTime, EmptyState, StatusBadge } from "@/components/shared";

const RESULT_TONE = {
  ok: "success",
  refused: "warning",
  error: "danger",
} as const;

/** Audit rows, newest first. Metadata shows as key=value (ids and numbers only). */
export function AuditTable({ rows }: { rows: AuditRow[] }) {
  if (rows.length === 0) {
    return (
      <EmptyState
        title="Nothing recorded"
        description="Audit entries appear here as actions and refusals happen."
      />
    );
  }
  return (
    <div className="bg-card overflow-x-auto rounded-lg border">
      <table className="w-full border-collapse text-sm">
        <thead className="text-muted-foreground bg-muted/40 border-b">
          <tr>
            <th scope="col" className="px-3 py-2.5 text-start text-xs font-medium">
              When
            </th>
            <th scope="col" className="px-3 py-2.5 text-start text-xs font-medium">
              Who
            </th>
            <th scope="col" className="px-3 py-2.5 text-start text-xs font-medium">
              Action
            </th>
            <th scope="col" className="px-3 py-2.5 text-start text-xs font-medium">
              Target
            </th>
            <th scope="col" className="px-3 py-2.5 text-start text-xs font-medium">
              Result
            </th>
            <th scope="col" className="px-3 py-2.5 text-start text-xs font-medium">
              Reason
            </th>
            <th scope="col" className="px-3 py-2.5 text-start text-xs font-medium">
              Details
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr
              key={r.id}
              className="hover:bg-muted/30 border-b align-top transition-colors last:border-0"
            >
              <td className="px-3 py-2.5 whitespace-nowrap">
                <DateTime value={r.createdAt} />
              </td>
              <td className="px-3 py-2.5">
                {r.adminId ? (
                  <Link
                    href={`/admins/${r.adminId}`}
                    className="underline-offset-4 hover:underline"
                  >
                    {r.admin?.name || r.admin?.email || r.adminId}
                  </Link>
                ) : (
                  "System"
                )}
              </td>
              <td className="px-3 py-2.5 font-mono text-xs">
                {r.action}
                {r.permission ? (
                  <div className="text-muted-foreground">{r.permission}</div>
                ) : null}
              </td>
              <td className="px-3 py-2.5 font-mono text-xs">
                {r.targetType ? `${r.targetType}:${r.targetId ?? ""}` : "—"}
              </td>
              <td className="px-3 py-2.5">
                <StatusBadge tone={RESULT_TONE[r.result]}>
                  {r.result}
                </StatusBadge>
              </td>
              <td className="max-w-xs px-3 py-2.5 break-words">
                {r.reason ?? "—"}
              </td>
              <td className="px-3 py-2.5 font-mono text-xs">
                {r.metadata &&
                typeof r.metadata === "object" &&
                !Array.isArray(r.metadata)
                  ? Object.entries(r.metadata).map(([k, v]) => (
                      <div key={k} className="break-all">
                        {k}={Array.isArray(v) ? v.join(",") : String(v)}
                      </div>
                    ))
                  : "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
