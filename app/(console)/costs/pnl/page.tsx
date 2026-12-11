import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import {
  actorFromSession,
  requirePermission,
} from "@/server/authz/permissions";
import { getMonthlyPnl } from "@/server/services/pnl";
import {
  ErrorState,
  Money,
  PageHeader,
  StatusBadge,
} from "@/components/shared";
import {
  BasisBadge,
  estimateSourceLabel,
  formatFactor,
} from "@/components/costs/basis-badge";
import { Can } from "@/components/permissions/can";
import { isMonth, monthLabel } from "@/lib/costs/months";
import { VENDOR_ESTIMATE_HINT, VENDOR_NAMES } from "@/lib/costs/vendors";
import type { MonthPnl, VendorMonth } from "@/lib/costs/pnl";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Monthly P&L" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * Costs → Monthly P&L (guide Step 3.4, A5 §4): revenue from Klecx, payment
 * fees, net revenue, AI cost (estimated, invoiced, calibrated), other vendors
 * and contribution, for the last 12 months.
 */
export default async function MonthlyPnlPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const { admin } = await requirePermission("costs.read");
  const actor = await actorFromSession(admin, await headers());
  const sp = await searchParams;
  const calibrate = sp.calibrated === "1";
  const report = await getMonthlyPnl(actor, { calibrate });
  const wanted =
    typeof sp.month === "string" && isMonth(sp.month) ? sp.month : null;
  const selected =
    report.months.find((m) => m.month === wanted) ?? report.months[0];
  const linkFor = (q: { month?: string; calibrated?: boolean }) => {
    const p = new URLSearchParams();
    const m = q.month ?? selected?.month;
    if (m) p.set("month", m);
    if (q.calibrated ?? calibrate) p.set("calibrated", "1");
    return `/costs/pnl?${p}`;
  };

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        title="Monthly P&L"
        description="Revenue against every cost, per calendar month (UTC). Amounts use a vendor's invoice when entered, else its recurring cost, else the estimate."
        badge={
          calibrate ? (
            <StatusBadge tone="warning">Calibrated estimates</StatusBadge>
          ) : undefined
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <Link
              href={linkFor({ calibrated: !calibrate })}
              prefetch={false}
              className="bg-card hover:bg-muted inline-flex h-10 items-center rounded-md border px-4 text-sm font-medium"
            >
              {calibrate ? "Use plain estimates" : "Use calibrated estimates"}
            </Link>
            <Can permission="costs.manage">
              <Link
                href="/costs/vendors"
                className="bg-primary text-primary-foreground hover:bg-primary/90 inline-flex h-10 items-center rounded-md px-4 text-sm font-medium"
              >
                Enter invoices
              </Link>
            </Can>
          </div>
        }
      />

      {report.klecxError ? (
        <ErrorState
          className="mb-6"
          title="Klecx's numbers are missing"
          message={`${report.klecxError.message} Revenue, payment fees and the AI estimate need them; invoices and recurring costs are shown.`}
          requestId={
            "requestId" in report.klecxError
              ? report.klecxError.requestId
              : null
          }
        />
      ) : null}

      {selected ? <Statement m={selected} calibrate={calibrate} /> : null}

      <section aria-labelledby="trend-heading" className="mt-8">
        <h2 id="trend-heading" className="mb-3 text-base font-semibold">
          Last 12 months
        </h2>
        <TrendTable
          months={report.months}
          selected={selected?.month}
          linkFor={linkFor}
        />
      </section>
    </div>
  );
}

function Row({
  label,
  hint,
  children,
  strong,
  indent,
  sign,
}: {
  label: React.ReactNode;
  hint?: string;
  children: React.ReactNode;
  strong?: boolean;
  indent?: boolean;
  sign?: "−" | "=";
}) {
  return (
    <tr
      className={cn(
        "border-b last:border-0",
        strong && "bg-muted/30 font-semibold"
      )}
    >
      <th
        scope="row"
        className={cn(
          "px-3 py-2 text-start font-normal",
          strong && "font-semibold",
          indent && "ps-8"
        )}
      >
        <span className="text-muted-foreground me-2 inline-block w-3 tabular-nums">
          {sign ?? ""}
        </span>
        <span title={hint}>{label}</span>
      </th>
      <td className="px-3 py-2 text-end">{children}</td>
    </tr>
  );
}

function VendorRow({ line }: { line: VendorMonth }) {
  return (
    <Row
      indent
      label={
        <span className="inline-flex flex-wrap items-center gap-2">
          {VENDOR_NAMES[line.vendor]} <BasisBadge line={line} />
        </span>
      }
      hint={VENDOR_ESTIMATE_HINT[line.vendor]}
    >
      <Money microUsd={line.amount} fallback="—" />
    </Row>
  );
}

function Statement({ m, calibrate }: { m: MonthPnl; calibrate: boolean }) {
  return (
    <section
      aria-labelledby="statement-heading"
      className="bg-card rounded-lg border"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <h2 id="statement-heading" className="text-base font-semibold">
          {monthLabel(m.month)}
        </h2>
        {m.complete ? (
          <StatusBadge tone="neutral">Month ended</StatusBadge>
        ) : (
          <StatusBadge tone="info">Month to date</StatusBadge>
        )}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <caption className="sr-only">
            Profit and loss for {monthLabel(m.month)}
          </caption>
          <tbody>
            <Row
              label="Gross revenue (excluding tax)"
              hint="Σ subscription.paid amounts reported by Klecx, tax removed (Creem collects tax as merchant of record)."
            >
              <Money microUsd={m.grossRevenue} />
            </Row>
            <Row
              sign="−"
              label="Refunds"
              hint="Σ refund.created amounts, tax removed."
            >
              <Money microUsd={m.refunds} />
            </Row>
            <Row
              sign="−"
              label={
                <span className="inline-flex flex-wrap items-center gap-2">
                  Payment fees <BasisBadge line={m.feesVendor} />
                </span>
              }
              hint="Creem's real fees when entered as an invoice (payout report); otherwise the fee rate in Cost settings × what buyers paid (tax included) + the fixed fee × payments."
            >
              <Money microUsd={m.fees} />
            </Row>
            <Row sign="=" strong label="Net revenue">
              <Money microUsd={m.netRevenue} />
            </Row>
            <Row
              sign="−"
              label={
                <span className="inline-flex flex-wrap items-center gap-2">
                  AI provider cost <BasisBadge line={m.ai} />
                </span>
              }
              hint="Invoiced when the provider's invoice is entered; otherwise Klecx's per-call estimate (provider price book) less the search free tier."
            >
              <Money microUsd={m.ai.amount} />
            </Row>
            <Row
              indent
              label="Estimated by Klecx (after search free tier)"
              hint={estimateSourceLabel(m.ai) ?? undefined}
            >
              <Money microUsd={m.ai.estimate} />
            </Row>
            <Row
              indent
              label="Search free tier taken off"
              hint="The month's first 5,000 grounded requests are free: their share of the search cost Klecx counted."
            >
              <Money microUsd={m.searchFreeTierMicroUsd} />
            </Row>
            <Row indent label="Invoiced">
              <Money microUsd={m.ai.invoiced} />
            </Row>
            <Row
              indent
              label={`Calibrated estimate ${m.ai.calibratedWith ? `(${formatFactor(m.ai.calibratedWith)} from ${monthLabel(m.ai.calibratedWith.month)})` : ""}`}
              hint={
                calibrate
                  ? "Used above while no invoice is entered."
                  : "Not used: switch to calibrated estimates to use it."
              }
            >
              <Money microUsd={m.ai.calibrated} />
            </Row>
            <Row sign="−" label="Other vendors">
              <Money microUsd={m.otherVendorsTotal} />
            </Row>
            {m.others.map((o) => (
              <VendorRow key={o.vendor} line={o} />
            ))}
            <Row sign="=" strong label="Contribution">
              <Money microUsd={m.contribution} colorize signed />
            </Row>
          </tbody>
        </table>
      </div>
      <div className="text-muted-foreground grid gap-x-6 gap-y-1 border-t px-4 py-3 text-xs sm:grid-cols-2">
        <p>
          Payments: {m.klecx?.paymentCount ?? "—"} · tax collected by Creem:{" "}
          <Money microUsd={m.klecx?.taxMicroUsd} />
        </p>
        <p title="Net revenue before fees − realized value of the credits used (guide A5 §4).">
          Unused paid credits (breakage):{" "}
          <Money microUsd={m.klecx?.breakageMicroUsd} />
        </p>
        {m.missing.length ? (
          <p className="sm:col-span-2">
            No amount yet for:{" "}
            {m.missing.map((v) => VENDOR_NAMES[v]).join(", ")}. Their cost
            counts as $0 until an invoice, recurring cost or estimate is
            entered.
          </p>
        ) : null}
      </div>
    </section>
  );
}

function TrendTable({
  months,
  selected,
  linkFor,
}: {
  months: MonthPnl[];
  selected?: string;
  linkFor: (q: { month?: string }) => string;
}) {
  const max = months.reduce((a, m) => {
    const v = m.contribution ?? 0n;
    const abs = v < 0n ? -v : v;
    return abs > a ? abs : a;
  }, 0n);
  const cols = [
    "Month",
    "Gross revenue",
    "Refunds",
    "Fees",
    "Net revenue",
    "AI cost",
    "Other vendors",
    "Contribution",
  ];
  return (
    <div className="bg-card overflow-x-auto rounded-lg border">
      <table className="w-full border-collapse text-sm">
        <caption className="sr-only">
          Monthly P&L, last 12 months, newest first
        </caption>
        <thead className="text-muted-foreground bg-muted/40 border-b">
          <tr>
            {cols.map((c, i) => (
              <th
                key={c}
                scope="col"
                className={cn(
                  "px-3 py-2.5 text-xs font-medium",
                  i === 0 ? "text-start" : "text-end"
                )}
              >
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {months.map((m) => {
            const c = m.contribution;
            const width =
              c === null || max === 0n
                ? 0
                : Number(((c < 0n ? -c : c) * 100n) / max);
            return (
              <tr
                key={m.month}
                aria-current={m.month === selected ? "true" : undefined}
                className={cn(
                  "hover:bg-muted/30 border-b last:border-0",
                  m.month === selected && "bg-muted/40"
                )}
              >
                <th scope="row" className="px-3 py-2 text-start font-normal">
                  <Link
                    href={linkFor({ month: m.month })}
                    className="underline-offset-4 hover:underline"
                  >
                    {monthLabel(m.month)}
                  </Link>
                  {m.complete ? null : (
                    <span className="text-muted-foreground ms-1 text-xs">
                      (to date)
                    </span>
                  )}
                </th>
                <td className="px-3 py-2 text-end">
                  <Money microUsd={m.grossRevenue} />
                </td>
                <td className="px-3 py-2 text-end">
                  <Money microUsd={m.refunds} />
                </td>
                <td className="px-3 py-2 text-end">
                  <Money microUsd={m.fees} />
                </td>
                <td className="px-3 py-2 text-end">
                  <Money microUsd={m.netRevenue} />
                </td>
                <td className="px-3 py-2 text-end">
                  <Money microUsd={m.ai.amount} />
                  {m.ai.basis && m.ai.basis !== "invoiced" ? (
                    <span
                      className="text-muted-foreground ms-1 text-xs"
                      title={`AI cost is ${m.ai.basis}`}
                    >
                      ({m.ai.basis.slice(0, 3)}.)
                    </span>
                  ) : null}
                </td>
                <td className="px-3 py-2 text-end">
                  <Money microUsd={m.otherVendorsTotal} />
                </td>
                <td className="px-3 py-2 text-end">
                  <div className="flex items-center justify-end gap-2">
                    <span
                      aria-hidden="true"
                      className="bg-muted hidden h-2 w-24 overflow-hidden rounded sm:block"
                    >
                      <span
                        className={cn(
                          "block h-full",
                          c !== null && c < 0n ? "bg-danger" : "bg-success"
                        )}
                        style={{ width: `${width}%` }}
                      />
                    </span>
                    <Money microUsd={c} colorize signed />
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
