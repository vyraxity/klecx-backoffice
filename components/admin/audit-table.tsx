import Link from "next/link";
import type { AuditRow } from "@/server/services/audit-log";
import { StatusPill } from "@/components/admin/page-header";
import { formatUtc } from "@/lib/format/date";

const RESULT_TONE = { ok: "good", refused: "warn", error: "bad" } as const;

/** Audit rows, newest first. Metadata shows as key=value (ids and numbers only). */
export function AuditTable({ rows }: { rows: AuditRow[] }) {
  if (rows.length === 0)
    return <p className="text-muted-foreground text-sm">Nothing recorded.</p>;
  return (
    <div className="bg-card overflow-x-auto rounded-lg border">
      <table className="w-full text-sm">
        <thead className="text-muted-foreground border-b">
          <tr>
            <th className="px-3 py-2 text-start font-medium">When</th>
            <th className="px-3 py-2 text-start font-medium">Who</th>
            <th className="px-3 py-2 text-start font-medium">Action</th>
            <th className="px-3 py-2 text-start font-medium">Target</th>
            <th className="px-3 py-2 text-start font-medium">Result</th>
            <th className="px-3 py-2 text-start font-medium">Reason</th>
            <th className="px-3 py-2 text-start font-medium">Details</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-b align-top last:border-0">
              <td className="px-3 py-2 whitespace-nowrap">
                {formatUtc(r.createdAt)}
              </td>
              <td className="px-3 py-2">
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
              <td className="px-3 py-2 font-mono text-xs">
                {r.action}
                {r.permission ? (
                  <div className="text-muted-foreground">{r.permission}</div>
                ) : null}
              </td>
              <td className="px-3 py-2 font-mono text-xs">
                {r.targetType ? `${r.targetType}:${r.targetId ?? ""}` : "—"}
              </td>
              <td className="px-3 py-2">
                <StatusPill tone={RESULT_TONE[r.result]}>{r.result}</StatusPill>
              </td>
              <td className="max-w-xs px-3 py-2 break-words">
                {r.reason ?? "—"}
              </td>
              <td className="px-3 py-2 font-mono text-xs">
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
