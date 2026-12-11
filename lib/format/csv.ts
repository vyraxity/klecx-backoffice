/**
 * Formula-safe CSV encoding (prevents spreadsheet formula injection on cells
 * starting with `=`, `+`, `-`, `@`, tab, or CR, matching `audit-log.ts`).
 */

export function csvCell(v: unknown): string {
  let s =
    v === null || v === undefined
      ? ""
      : v instanceof Date
        ? v.toISOString()
        : typeof v === "object"
          ? JSON.stringify(v)
          : String(v);
  if (/^[\t\r=+\-@]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

export function buildCsv(
  headers: readonly string[],
  rows: readonly (readonly unknown[])[]
): string {
  const lines = [headers.map(csvCell).join(",")];
  for (const row of rows) {
    lines.push(row.map(csvCell).join(","));
  }
  return `${lines.join("\n")}\n`;
}
