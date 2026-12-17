import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/server/authz/permissions";
import { klecxResult } from "@/server/klecx/page-result";
import {
  getCreditHistory,
  getCredits,
  getUsage,
  openAdjustmentRequests,
  parseHistoryFilters,
} from "@/server/services/credits";
import { personPath } from "@/lib/routes/people";
import {
  CREDIT_CATEGORY_LABELS,
  CREDIT_HISTORY_TYPES,
  HISTORY_LABELS,
  USAGE_KIND_LABELS,
  type CreditCategory,
  type KlecxUserCredits,
} from "@/lib/schemas/klecx/credits";
import {
  Credits,
  DateTime,
  EmptyState,
  StatusBadge,
} from "@/components/shared";
import { KlecxErrorBox } from "@/components/people/klecx-error";
import { AdjustCreditsButton } from "@/components/people/adjust-credits-button";
import { RunAdjustmentButton } from "@/components/people/run-adjustment-button";
import { loadActor } from "../load";

export const metadata: Metadata = { title: "Person credits" };

const TYPE_LABELS: Record<(typeof CREDIT_HISTORY_TYPES)[number], string> = {
  all: "All",
  usage: "Usage",
  grants: "Grants",
  other: "Expiries, refunds, adjustments",
};

/** A ledger reason code in words (`admin_adjust:<category>` → "Adjustment: Outage compensation"). */
function reasonLabel(type: string, reason: string | null): string {
  if (reason?.startsWith("admin_adjust:")) {
    const c = reason.slice("admin_adjust:".length) as CreditCategory;
    return `Adjustment: ${CREDIT_CATEGORY_LABELS[c] ?? c}`;
  }
  const byReason: Record<string, string> = {
    monthly_free: "Sign-up allowance",
    free_monthly: "Free monthly allowance",
    yearly_monthly: "Yearly plan: monthly allowance",
    "subscription.paid": "Plan allowance (payment)",
    plan_upgrade: "Plan upgrade",
    plan_ended: "Plan ended",
  };
  if (reason && byReason[reason])
    return `${type.toLowerCase()}: ${byReason[reason]}`;
  return reason ? `${type.toLowerCase()}: ${reason}` : type.toLowerCase();
}

function Bars({
  rows,
  caption,
}: {
  rows: { label: string; value: number }[];
  caption: string;
}) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <table className="w-full text-sm">
      <caption className="px-1 pb-1 text-start font-medium">{caption}</caption>
      <tbody>
        {rows.map((r) => (
          <tr key={r.label}>
            <th scope="row" className="w-40 py-1 pe-3 text-start font-normal">
              {r.label}
            </th>
            <td className="py-1">
              <div className="bg-muted h-2 w-full rounded">
                <div
                  className="h-2 rounded bg-[var(--chart-1)]"
                  style={{ width: `${(r.value / max) * 100}%` }}
                />
              </div>
            </td>
            <td className="w-24 py-1 ps-3 text-end tabular-nums">
              <Credits amount={r.value} showUnit={false} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function BalanceCard({
  c,
  adjust,
}: {
  c: KlecxUserCredits;
  adjust: React.ReactNode;
}) {
  return (
    <section
      aria-labelledby="balance-heading"
      className="bg-card flex flex-col gap-3 rounded-lg border p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="balance-heading" className="font-medium">
            Balance
          </h2>
          <p className="text-2xl font-semibold tabular-nums">
            <Credits amount={c.balance.total} />
          </p>
          <p className="text-muted-foreground text-sm">
            Plan <Credits amount={c.balance.plan} showUnit={false} /> · Top-up{" "}
            <Credits amount={c.balance.topup} showUnit={false} />
          </p>
        </div>
        <div className="flex flex-col items-end gap-2">
          {c.frozen ? (
            <StatusBadge tone="danger" dot>
              Credits frozen
            </StatusBadge>
          ) : null}
          {adjust}
        </div>
      </div>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-muted-foreground inline">Plan in effect: </dt>
          <dd className="inline">{c.effectivePlan}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground inline">Current allowance: </dt>
          <dd className="inline">
            {c.allowance.plan}, <Credits amount={c.allowance.credits} />
            {c.allowance.since ? (
              <>
                {" "}
                since <DateTime value={c.allowance.since} />
              </>
            ) : null}
          </dd>
        </div>
        <div className="sm:col-span-2">
          <dt className="text-muted-foreground inline">Allowance key: </dt>
          <dd className="inline font-mono text-xs break-all">
            {c.allowance.key ?? "— (not stamped yet)"}
          </dd>
        </div>
        {c.frozen ? (
          <div className="sm:col-span-2">
            <dt className="text-muted-foreground inline">Frozen: </dt>
            <dd className="inline">
              <DateTime value={c.frozen.at} />
              {c.frozen.reason ? ` — ${c.frozen.reason}` : ""}
            </dd>
          </div>
        ) : null}
      </dl>
      <div className="bg-muted/40 rounded-md p-3 text-sm">
        <p className="font-medium">Next allowance</p>
        <p>{c.nextGrant.explanation}</p>
        {c.nextGrant.resetsAt ? (
          <p className="text-muted-foreground mt-1 text-xs">
            Credits reset <DateTime value={c.nextGrant.resetsAt} />
            {c.nextGrant.amount !== null
              ? ` · ${c.nextGrant.amount.toLocaleString("en-US")} credits`
              : ""}
          </p>
        ) : null}
      </div>
    </section>
  );
}

/**
 * The person's **Credits** tab (guide Step 5.2, `ADMIN_CONSOLE.md` §3, §7, §16,
 * `credits.read`): "why do I have N credits?", **Adjust credits** (with
 * `credits.adjust`; above the admin's limit it becomes an approval request,
 * guide A3), open requests with **Run**, the usage of a credit period and the
 * credit history with a CSV download. Klecx sends no workspace titles and
 * member names only with `users.pii`.
 */
export default async function PersonCreditsPage({
  params,
  searchParams,
}: {
  params: Promise<{ userId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { access } = await requirePermission("credits.read");
  const userId = decodeURIComponent((await params).userId);
  const sp = await searchParams;
  const period = sp.period === "prev" ? "prev" : "current";
  const filters = parseHistoryFilters(sp);
  const actor = await loadActor();
  const credits = await klecxResult(() => getCredits(actor, userId));
  if (credits.error) return <KlecxErrorBox error={credits.error} />;
  const c = credits.data;
  // Without a credit account Klecx has no usage to show (it answers 404).
  const [usage, history, requests] = await Promise.all([
    c.hasAccount
      ? klecxResult(() => getUsage(actor, userId, period))
      : Promise.resolve(null),
    klecxResult(() => getCreditHistory(actor, userId, filters)),
    openAdjustmentRequests(actor, userId),
  ]);
  const base = personPath(userId, "credits");
  const qs = (patch: Record<string, string | undefined>) => {
    const q = new URLSearchParams();
    const merged = {
      period: period === "prev" ? "prev" : undefined,
      type: filters.type === "all" ? undefined : filters.type,
      ...patch,
    };
    for (const [k, v] of Object.entries(merged)) if (v) q.set(k, v);
    return q.size ? `${base}?${q}` : base;
  };

  return (
    <div className="flex flex-col gap-6">
      {requests.length > 0 ? (
        <section
          aria-labelledby="requests-heading"
          className="flex flex-col gap-2"
        >
          <h2 id="requests-heading" className="font-medium">
            Adjustment requests
          </h2>
          <ul className="flex flex-col gap-2">
            {requests.map((r) => {
              const change = `${r.delta > 0 ? "+" : ""}${r.delta.toLocaleString("en-US")} credits, ${CREDIT_CATEGORY_LABELS[r.category as CreditCategory] ?? r.category}`;
              return (
                <li
                  key={r.id}
                  className="bg-card flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 text-sm"
                >
                  <div className="flex flex-col gap-0.5">
                    <span>
                      <span className="font-medium tabular-nums">{change}</span>{" "}
                      <StatusBadge
                        tone={r.status === "APPROVED" ? "success" : "warning"}
                        dot
                      >
                        {r.status === "APPROVED"
                          ? "approved"
                          : "waiting for approval"}
                      </StatusBadge>
                    </span>
                    <span className="text-muted-foreground">
                      Asked by {r.requester}, <DateTime value={r.createdAt} /> —{" "}
                      {r.reason}
                    </span>
                    {r.status === "APPROVED" && r.validUntil ? (
                      <span className="text-muted-foreground text-xs">
                        Can run until <DateTime value={r.validUntil} />
                      </span>
                    ) : null}
                  </div>
                  {r.canRun ? (
                    <RunAdjustmentButton
                      approvalId={r.id}
                      target={`Klecx account ${userId}`}
                      change={change}
                    />
                  ) : r.status === "PENDING" ? (
                    <Link
                      href="/approvals"
                      className="text-sm underline-offset-4 hover:underline"
                    >
                      Approvals
                    </Link>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      <BalanceCard
        c={c}
        adjust={
          access.permissions.has("credits.adjust") && c.hasAccount ? (
            <AdjustCreditsButton
              userId={userId}
              target={`Klecx account ${userId}`}
              limit={actor.access.creditAdjustLimit}
              dailyLimit={actor.access.creditAdjustDailyLimit}
              balance={c.balance.total}
            />
          ) : null
        }
      />

      <section aria-labelledby="recent-heading" className="flex flex-col gap-2">
        <h2 id="recent-heading" className="font-medium">
          Grants, expiries, refunds and adjustments
        </h2>
        {c.recent.length === 0 ? (
          <EmptyState
            title="Nothing yet"
            description="No grants, expiries, refunds or adjustments on this account."
          />
        ) : (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <caption className="sr-only">Last 20, newest first</caption>
              <thead className="bg-muted/50">
                <tr>
                  <th scope="col" className="px-3 py-2 text-start font-medium">
                    When
                  </th>
                  <th scope="col" className="px-3 py-2 text-start font-medium">
                    What
                  </th>
                  <th scope="col" className="px-3 py-2 text-end font-medium">
                    Plan
                  </th>
                  <th scope="col" className="px-3 py-2 text-end font-medium">
                    Top-up
                  </th>
                  <th scope="col" className="px-3 py-2 text-end font-medium">
                    Balance after
                  </th>
                </tr>
              </thead>
              <tbody>
                {c.recent.map((r) => (
                  <tr key={r.id} className="border-t">
                    <td className="px-3 py-2">
                      <DateTime value={r.at} />
                    </td>
                    <td className="px-3 py-2 first-letter:uppercase">
                      {reasonLabel(r.type, r.reason)}
                    </td>
                    <td className="px-3 py-2 text-end tabular-nums">
                      <Credits
                        amount={r.planDelta}
                        signed
                        colorize
                        showUnit={false}
                      />
                    </td>
                    <td className="px-3 py-2 text-end tabular-nums">
                      <Credits
                        amount={r.topupDelta}
                        signed
                        colorize
                        showUnit={false}
                      />
                    </td>
                    <td className="px-3 py-2 text-end tabular-nums">
                      <Credits
                        amount={r.planAfter + r.topupAfter}
                        showUnit={false}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="usage-heading" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="usage-heading" className="font-medium">
            Usage
          </h2>
          <nav aria-label="Credit period" className="flex gap-3 text-sm">
            {(["current", "prev"] as const).map((p) => (
              <Link
                key={p}
                href={qs({
                  period: p === "prev" ? "prev" : undefined,
                  cursor: undefined,
                })}
                aria-current={p === period ? "page" : undefined}
                className={
                  p === period
                    ? "font-medium underline underline-offset-4"
                    : "text-muted-foreground hover:underline"
                }
              >
                {p === "current" ? "This credit period" : "Previous period"}
              </Link>
            ))}
          </nav>
        </div>
        {!usage ? (
          <EmptyState
            title="No usage"
            description="This person has no credit account yet."
          />
        ) : usage.error ? (
          <KlecxErrorBox error={usage.error} />
        ) : (
          (() => {
            const { summary: s, timeseries: t, members: m } = usage.data;
            const maxDay = Math.max(1, ...t.points.map((p) => p.credits));
            return (
              <div className="flex flex-col gap-4">
                <p className="text-muted-foreground text-sm">
                  {s.periodStart ? (
                    <>
                      From <DateTime value={s.periodStart} />
                      {s.periodEnd ? (
                        <>
                          {" "}
                          to <DateTime value={s.periodEnd} />
                        </>
                      ) : (
                        " (running)"
                      )}
                      .{" "}
                    </>
                  ) : null}
                  Used <Credits amount={s.used} /> of a{" "}
                  <Credits amount={s.allowance} /> allowance in{" "}
                  {s.generations.toLocaleString("en-US")} AI calls; today{" "}
                  <Credits amount={s.dailyCap.used} showUnit={false} /> of the
                  daily cap of{" "}
                  <Credits amount={s.dailyCap.cap} showUnit={false} />.
                  {s.webSearch.searches > 0
                    ? ` Web searches: ${s.webSearch.searches.toLocaleString("en-US")} (${s.webSearch.credits.toLocaleString("en-US")} credits).`
                    : ""}
                </p>
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="bg-card rounded-lg border p-3">
                    <Bars
                      caption="By kind"
                      rows={s.byKind
                        .filter((k) => k.credits > 0)
                        .map((k) => ({
                          label: USAGE_KIND_LABELS[k.kind] ?? k.kind,
                          value: k.credits,
                        }))}
                    />
                  </div>
                  <div className="bg-card rounded-lg border p-3">
                    <Bars
                      caption="By model"
                      rows={s.byModel.map((k) => ({
                        label: k.modelKey,
                        value: k.credits,
                      }))}
                    />
                  </div>
                </div>
                <div className="bg-card overflow-x-auto rounded-lg border p-3">
                  <table className="w-full text-sm">
                    <caption className="px-1 pb-1 text-start font-medium">
                      Credits per day, last 30 days (UTC)
                    </caption>
                    <thead className="sr-only">
                      <tr>
                        <th scope="col">Day</th>
                        <th scope="col">Credits</th>
                        <th scope="col">AI calls</th>
                      </tr>
                    </thead>
                    <tbody>
                      {t.points.map((p) => (
                        <tr key={p.day}>
                          <th
                            scope="row"
                            className="w-28 py-0.5 pe-3 text-start font-normal tabular-nums"
                          >
                            {p.day}
                          </th>
                          <td className="py-0.5">
                            <div
                              className="h-2 rounded bg-[var(--chart-1)]"
                              style={{
                                width: `${(p.credits / maxDay) * 100}%`,
                              }}
                            />
                          </td>
                          <td className="w-20 py-0.5 ps-3 text-end tabular-nums">
                            {p.credits.toLocaleString("en-US")}
                          </td>
                          <td className="text-muted-foreground w-20 py-0.5 ps-3 text-end tabular-nums">
                            {p.generations} calls
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {m.members.length > 0 ? (
                  <div className="overflow-x-auto rounded-lg border">
                    <table className="w-full text-sm">
                      <caption className="px-3 py-2 text-start font-medium">
                        Who spent these credits (calls in this person&apos;s
                        workspaces)
                      </caption>
                      <thead className="bg-muted/50">
                        <tr>
                          <th
                            scope="col"
                            className="px-3 py-2 text-start font-medium"
                          >
                            Person
                          </th>
                          <th
                            scope="col"
                            className="px-3 py-2 text-end font-medium"
                          >
                            Prompts
                          </th>
                          <th
                            scope="col"
                            className="px-3 py-2 text-end font-medium"
                          >
                            Asks
                          </th>
                          <th
                            scope="col"
                            className="px-3 py-2 text-end font-medium"
                          >
                            Other
                          </th>
                          <th
                            scope="col"
                            className="px-3 py-2 text-end font-medium"
                          >
                            Total
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {m.members.map((x) => (
                          <tr key={x.userId} className="border-t">
                            <td className="px-3 py-2">
                              {x.isAccountOwner ? (
                                "This person"
                              ) : (
                                <Link
                                  href={personPath(x.userId)}
                                  className="underline-offset-4 hover:underline"
                                >
                                  {x.name ?? (
                                    <span className="font-mono text-xs">
                                      {x.userId}
                                    </span>
                                  )}
                                </Link>
                              )}
                            </td>
                            <td className="px-3 py-2 text-end tabular-nums">
                              {x.prompts.toLocaleString("en-US")}
                            </td>
                            <td className="px-3 py-2 text-end tabular-nums">
                              {x.asks.toLocaleString("en-US")}
                            </td>
                            <td className="px-3 py-2 text-end tabular-nums">
                              {x.other.toLocaleString("en-US")}
                            </td>
                            <td className="px-3 py-2 text-end tabular-nums">
                              {x.total.toLocaleString("en-US")}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null}
              </div>
            );
          })()
        )}
      </section>

      <section
        aria-labelledby="history-heading"
        className="flex flex-col gap-2"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="history-heading" className="font-medium">
            Credit history
          </h2>
          <a
            href={`/api/people/${encodeURIComponent(userId)}/credit-history${filters.type === "all" ? "" : `?type=${filters.type}`}`}
            className="text-sm underline-offset-4 hover:underline"
          >
            Download CSV
          </a>
        </div>
        <nav
          aria-label="History filter"
          className="flex flex-wrap gap-3 text-sm"
        >
          {CREDIT_HISTORY_TYPES.map((t) => (
            <Link
              key={t}
              href={qs({
                type: t === "all" ? undefined : t,
                cursor: undefined,
              })}
              aria-current={t === filters.type ? "page" : undefined}
              className={
                t === filters.type
                  ? "font-medium underline underline-offset-4"
                  : "text-muted-foreground hover:underline"
              }
            >
              {TYPE_LABELS[t]}
            </Link>
          ))}
        </nav>
        {history.error ? (
          <KlecxErrorBox error={history.error} />
        ) : history.data.entries.length === 0 ? (
          <EmptyState
            title="No lines"
            description="Nothing in the credit history for this filter."
          />
        ) : (
          <>
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full text-sm">
                <caption className="sr-only">
                  Credit history, newest first
                </caption>
                <thead className="bg-muted/50">
                  <tr>
                    <th
                      scope="col"
                      className="px-3 py-2 text-start font-medium"
                    >
                      When
                    </th>
                    <th
                      scope="col"
                      className="px-3 py-2 text-start font-medium"
                    >
                      What
                    </th>
                    <th
                      scope="col"
                      className="px-3 py-2 text-start font-medium"
                    >
                      Model
                    </th>
                    <th scope="col" className="px-3 py-2 text-end font-medium">
                      Credits
                    </th>
                    <th scope="col" className="px-3 py-2 text-end font-medium">
                      Balance after
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {history.data.entries.map((e) => (
                    <tr key={e.id} className="border-t">
                      <td className="px-3 py-2">
                        <DateTime value={e.at} />
                      </td>
                      <td className="px-3 py-2">
                        {e.type === "usage"
                          ? (USAGE_KIND_LABELS[e.label] ?? e.label)
                          : (HISTORY_LABELS[e.label] ?? e.label)}
                        {e.byOther ? (
                          <span className="text-muted-foreground">
                            {" "}
                            · by a collaborator
                          </span>
                        ) : null}
                      </td>
                      <td className="px-3 py-2 font-mono text-xs">
                        {e.modelKey ?? ""}
                      </td>
                      <td className="px-3 py-2 text-end tabular-nums">
                        <Credits
                          amount={e.amount}
                          signed
                          colorize
                          showUnit={false}
                        />
                      </td>
                      <td className="px-3 py-2 text-end tabular-nums">
                        <Credits amount={e.balanceAfter} showUnit={false} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex gap-4 text-sm">
              {filters.cursor ? (
                <Link
                  href={qs({ cursor: undefined })}
                  className="underline-offset-4 hover:underline"
                >
                  Newest
                </Link>
              ) : null}
              {history.data.nextCursor ? (
                <Link
                  href={qs({ cursor: history.data.nextCursor })}
                  className="underline-offset-4 hover:underline"
                >
                  Next page
                </Link>
              ) : null}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
