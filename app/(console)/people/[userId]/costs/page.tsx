import type { Metadata } from "next";
import { requirePermission } from "@/server/authz/permissions";
import { klecxResult } from "@/server/klecx/page-result";
import { getPersonCosts } from "@/server/services/people";
import { personPath } from "@/lib/routes/people";
import type { KlecxUserCostTotals } from "@/lib/schemas/klecx/user-costs";
import { Credits, EmptyState, Money } from "@/components/shared";
import { KlecxErrorBox } from "@/components/people/klecx-error";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { loadActor } from "../load";

export const metadata: Metadata = { title: "Person costs" };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const usd = (n: number) => BigInt(Math.round(n));

function addTotals(
  a: KlecxUserCostTotals,
  b: KlecxUserCostTotals
): KlecxUserCostTotals {
  return {
    calls: a.calls + b.calls,
    failedCalls: a.failedCalls + b.failedCalls,
    providerCostMicroUsd: a.providerCostMicroUsd + b.providerCostMicroUsd,
    creditsCharged: a.creditsCharged + b.creditsCharged,
    listValueMicroUsd: a.listValueMicroUsd + b.listValueMicroUsd,
    realizedValueMicroUsd: a.realizedValueMicroUsd + b.realizedValueMicroUsd,
    marginMicroUsd: a.marginMicroUsd + b.marginMicroUsd,
  };
}

const COLUMNS: {
  key: keyof KlecxUserCostTotals;
  label: string;
  money?: boolean;
  credits?: boolean;
}[] = [
  { key: "calls", label: "Calls" },
  { key: "failedCalls", label: "Failed" },
  { key: "providerCostMicroUsd", label: "Provider cost", money: true },
  { key: "creditsCharged", label: "Credits", credits: true },
  { key: "listValueMicroUsd", label: "List value", money: true },
  { key: "realizedValueMicroUsd", label: "Realized value", money: true },
  { key: "marginMicroUsd", label: "Margin", money: true },
];

function Cells({ t }: { t: KlecxUserCostTotals }) {
  return (
    <>
      {COLUMNS.map((c) => (
        <td key={c.key} className="px-3 py-1.5 text-right tabular-nums">
          {c.money ? (
            <Money
              microUsd={usd(t[c.key])}
              colorize={c.key === "marginMicroUsd"}
              signed={c.key === "marginMicroUsd"}
            />
          ) : c.credits ? (
            <Credits amount={t[c.key]} showUnit={false} />
          ) : (
            t[c.key].toLocaleString("en-US")
          )}
        </td>
      ))}
    </>
  );
}

function Head({ first }: { first: string }) {
  return (
    <thead className="bg-muted/50">
      <tr>
        <th scope="col" className="px-3 py-1.5 text-left font-medium">
          {first}
        </th>
        {COLUMNS.map((c) => (
          <th
            key={c.key}
            scope="col"
            className="px-3 py-1.5 text-right font-medium"
          >
            {c.label}
          </th>
        ))}
      </tr>
    </thead>
  );
}

function Breakdown({
  caption,
  first,
  rows,
}: {
  caption: string;
  first: string;
  rows: { label: string; t: KlecxUserCostTotals }[];
}) {
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full text-sm">
        <caption className="px-3 py-2 text-left font-medium">{caption}</caption>
        <Head first={first} />
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} className="border-t">
              <th scope="row" className="px-3 py-1.5 text-left font-normal">
                {r.label}
              </th>
              <Cells t={r.t} />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Person → Costs (guide Steps 3.3/4.1, `costs.accounts`): the person's daily
 * AI cost, credits, value and margin, split by kind and model, and between
 * calls they paid for and calls in other people's workspaces (paid by those
 * owners). Aggregates only: no list of individual calls (guide A4).
 */
export default async function PersonCostsPage({
  params,
  searchParams,
}: {
  params: Promise<{ userId: string }>;
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  await requirePermission("costs.accounts");
  const userId = decodeURIComponent((await params).userId);
  const sp = await searchParams;
  const range = {
    from: sp.from && DAY.test(sp.from) ? sp.from : undefined,
    to: sp.to && DAY.test(sp.to) ? sp.to : undefined,
  };
  const actor = await loadActor();
  const res = await klecxResult(() => getPersonCosts(actor, userId, range));

  return (
    <section aria-labelledby="costs-heading" className="flex flex-col gap-4">
      <h2 id="costs-heading" className="font-medium">
        AI costs
      </h2>
      <form
        method="get"
        action={personPath(userId, "costs")}
        className="flex flex-wrap items-end gap-3"
      >
        <div className="flex flex-col gap-1">
          <Label htmlFor="costs-from">From (UTC)</Label>
          <Input
            id="costs-from"
            name="from"
            type="date"
            defaultValue={res.data?.range.from ?? range.from}
          />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="costs-to">To (UTC)</Label>
          <Input
            id="costs-to"
            name="to"
            type="date"
            defaultValue={res.data?.range.to ?? range.to}
          />
        </div>
        <Button type="submit" variant="outline">
          Show
        </Button>
      </form>

      {res.error ? (
        <KlecxErrorBox error={res.error} />
      ) : (
        (() => {
          const d = res.data;
          const total = addTotals(d.paidByUser, d.inOtherWorkspaces);
          if (total.calls === 0) {
            return (
              <EmptyState
                title="No AI calls in this range"
                description={`${d.range.from} to ${d.range.to} (${d.range.days} days, UTC). Costs come from Klecx's daily rollups, refreshed hourly.`}
              />
            );
          }
          const maxDay = Math.max(
            1,
            ...d.daily.map(
              (x) =>
                x.paidByUser.providerCostMicroUsd +
                x.inOtherWorkspaces.providerCostMicroUsd
            )
          );
          return (
            <>
              <p className="text-muted-foreground text-sm">
                {d.range.from} to {d.range.to} ({d.range.days} days, UTC) ·
                payer plan now {d.plan}. Realized value counts only
                plan-allowance credits at the payer plan&apos;s price per
                credit.
              </p>
              <Breakdown
                caption="Totals"
                first="Who paid"
                rows={[
                  { label: "Paid by this person", t: d.paidByUser },
                  {
                    label: "In other people's workspaces",
                    t: d.inOtherWorkspaces,
                  },
                  { label: "All", t: total },
                ]}
              />
              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full text-sm">
                  <caption className="px-3 py-2 text-left font-medium">
                    Daily (both payers)
                  </caption>
                  <thead className="bg-muted/50">
                    <tr>
                      <th
                        scope="col"
                        className="px-3 py-1.5 text-left font-medium"
                      >
                        Day
                      </th>
                      <th
                        scope="col"
                        className="px-3 py-1.5 text-left font-medium"
                      >
                        Provider cost
                      </th>
                      {COLUMNS.filter(
                        (c) => c.key !== "providerCostMicroUsd"
                      ).map((c) => (
                        <th
                          key={c.key}
                          scope="col"
                          className="px-3 py-1.5 text-right font-medium"
                        >
                          {c.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {d.daily.map((x) => {
                      const t = addTotals(x.paidByUser, x.inOtherWorkspaces);
                      const pct = Math.round(
                        (t.providerCostMicroUsd / maxDay) * 100
                      );
                      return (
                        <tr key={x.day} className="border-t">
                          <th
                            scope="row"
                            className="px-3 py-1.5 text-left font-normal tabular-nums"
                          >
                            {x.day}
                          </th>
                          <td className="min-w-40 px-3 py-1.5">
                            <div className="flex items-center gap-2">
                              <span
                                aria-hidden="true"
                                className="bg-primary/70 h-2 rounded"
                                style={{ width: `${Math.max(pct, 1)}%` }}
                              />
                              <Money microUsd={usd(t.providerCostMicroUsd)} />
                            </div>
                          </td>
                          {COLUMNS.filter(
                            (c) => c.key !== "providerCostMicroUsd"
                          ).map((c) => (
                            <td
                              key={c.key}
                              className="px-3 py-1.5 text-right tabular-nums"
                            >
                              {c.money ? (
                                <Money
                                  microUsd={usd(t[c.key])}
                                  colorize={c.key === "marginMicroUsd"}
                                  signed={c.key === "marginMicroUsd"}
                                />
                              ) : c.credits ? (
                                <Credits amount={t[c.key]} showUnit={false} />
                              ) : (
                                t[c.key].toLocaleString("en-US")
                              )}
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <Breakdown
                caption="By kind"
                first="Kind"
                rows={d.byKind.map((x) => ({
                  label: x.kind,
                  t: addTotals(x.paidByUser, x.inOtherWorkspaces),
                }))}
              />
              <Breakdown
                caption="By model"
                first="Model"
                rows={d.byModel.map((x) => ({
                  label: x.modelKey,
                  t: addTotals(x.paidByUser, x.inOtherWorkspaces),
                }))}
              />
            </>
          );
        })()
      )}
    </section>
  );
}
