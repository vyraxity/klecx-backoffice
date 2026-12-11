import { StatusBadge } from "@/components/shared";
import { factorValue, type VendorMonth } from "@/lib/costs/pnl";

const ESTIMATE_SOURCE: Record<
  NonNullable<VendorMonth["estimateSource"]>,
  string
> = {
  klecx: "Klecx's per-call estimate, less the search free tier",
  fee_rate: "the configured Creem fee rate × payments",
  cloudinary_usage: "Cloudinary's usage API (daily job)",
  storage_rate: "Klecx's stored bytes × the storage rate",
  manual: "an estimate entered by staff",
};

export function formatFactor(line: Pick<VendorMonth, "factor">["factor"]) {
  return line ? `×${factorValue(line).toFixed(3)}` : "—";
}

/** Which amount the P&L uses for a vendor, and how it was computed (in the tooltip). */
export function BasisBadge({ line }: { line: VendorMonth }) {
  switch (line.basis) {
    case "invoiced":
      return (
        <StatusBadge tone="success" dot>
          <span title="The sum of this month's invoices.">invoiced</span>
        </StatusBadge>
      );
    case "recurring":
      return (
        <StatusBadge tone="info" dot>
          <span title="A recurring cost in force this month (replaced by an invoice when one is entered).">
            recurring
          </span>
        </StatusBadge>
      );
    case "calibrated":
      return (
        <StatusBadge tone="warning" dot>
          <span
            title={`The estimate × ${line.calibratedWith ? factorValue(line.calibratedWith).toFixed(3) : "?"}, the invoice ÷ estimate factor of ${line.calibratedWith?.month ?? "an earlier month"}.`}
          >
            calibrated {formatFactor(line.calibratedWith)}
          </span>
        </StatusBadge>
      );
    case "estimated":
      return (
        <StatusBadge tone="warning" dot>
          <span
            title={`Estimated from ${line.estimateSource ? ESTIMATE_SOURCE[line.estimateSource] : "an estimate"}.`}
          >
            estimated
          </span>
        </StatusBadge>
      );
    default:
      return (
        <StatusBadge tone="danger" dot>
          <span title="No invoice, recurring cost or estimate for this month.">
            no amount
          </span>
        </StatusBadge>
      );
  }
}

export function estimateSourceLabel(line: VendorMonth): string | null {
  return line.estimateSource ? ESTIMATE_SOURCE[line.estimateSource] : null;
}
