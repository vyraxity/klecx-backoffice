import {
  BYTES_PER_GB,
  SEARCH_FREE_REQUESTS_PER_MONTH,
  SEARCH_QUERY_MICRO_USD,
  VENDOR_KEYS,
  type VendorKey,
} from "@/lib/costs/vendors";

/**
 * The monthly P&L's arithmetic (guide A5 §4–6), pure and in integer micro-USD
 * (BigInt), so it is tested on its own (`__tests__/step-3-4-pnl-math.test.ts`).
 *
 *     Gross revenue (ex-tax) − refunds − payment fees = net revenue
 *     net revenue − AI provider cost − other vendors   = contribution
 *
 * For each vendor and month, the amount used is the first that exists of:
 * **invoiced** (sum of the month's invoices) → **recurring** (entries in force
 * that month) → **calibrated estimate** (only when asked: the estimate × the
 * latest earlier invoice ÷ estimate factor) → **estimate**.
 */

export type EntryKind = "invoice" | "estimate" | "recurring";
export type EntrySource = "manual" | "cloudinary_usage";

export type EntryLite = {
  vendorId: string;
  kind: EntryKind;
  source: EntrySource;
  month: string;
  endMonth: string | null;
  amountMicroUsd: bigint;
};

export type SettingsForMonth = {
  creemFeeBasisPoints: number;
  creemFeeFixedMicroUsd: bigint;
  storageMicroUsdPerGb: bigint | null;
  cloudinaryMicroUsdPerCredit: bigint | null;
};

/** A ratio kept exact: calibrated = estimate × num ÷ den. */
export type Factor = { num: bigint; den: bigint; month: string };

export type Basis = "invoiced" | "recurring" | "calibrated" | "estimated";

export type VendorMonth = {
  vendor: VendorKey;
  invoiced: bigint | null;
  recurring: bigint | null;
  estimate: bigint | null;
  /** Where the estimate came from. */
  estimateSource:
    | "klecx"
    | "fee_rate"
    | "cloudinary_usage"
    | "storage_rate"
    | "manual"
    | null;
  /** invoiced ÷ estimate this month, when both are known and the estimate isn't 0. */
  factor: Factor | null;
  /** The latest factor of an earlier month, applied to this month's estimate. */
  calibrated: bigint | null;
  calibratedWith: Factor | null;
  /** What the P&L uses, and which of the above it is. */
  amount: bigint | null;
  basis: Basis | null;
};

/** Klecx's numbers for a month (`/costs/summary` + `/usage/snapshot`). */
export type KlecxMonth = {
  grossRevenueMicroUsd: bigint;
  taxMicroUsd: bigint;
  refundsMicroUsd: bigint;
  providerFeeMicroUsd: bigint | null;
  paymentCount: number;
  providerCostMicroUsd: bigint;
  searches: number;
  searchQueries: number;
  realizedValueMicroUsd: bigint;
  breakageMicroUsd: bigint;
  creditsCharged: number;
  /** Average of the month's captured days; null when none was captured. */
  avgStoredBytes: bigint | null;
};

export type MonthPnl = {
  month: string;
  /** The month has ended (its numbers won't change any more, except invoices). */
  complete: boolean;
  /** Null when Klecx couldn't be read. */
  klecx: KlecxMonth | null;
  grossRevenue: bigint | null;
  refunds: bigint | null;
  fees: bigint | null;
  netRevenue: bigint | null;
  /** The search free tier taken off Klecx's estimate. */
  searchFreeTierMicroUsd: bigint | null;
  ai: VendorMonth;
  feesVendor: VendorMonth;
  others: VendorMonth[];
  otherVendorsTotal: bigint;
  /** Vendors (other than AI and fees) with no amount this month. */
  missing: VendorKey[];
  contribution: bigint | null;
  budgets: Partial<Record<VendorKey, bigint>>;
};

const sum = (xs: bigint[]): bigint => xs.reduce((a, b) => a + b, 0n);

/** Creem's fee: percent of what buyers paid (tax included) + a fixed amount per payment. */
export function paymentFeeEstimate(
  input: { grossMicroUsd: bigint; taxMicroUsd: bigint; paymentCount: number },
  s: Pick<SettingsForMonth, "creemFeeBasisPoints" | "creemFeeFixedMicroUsd">
): bigint {
  const charged = input.grossMicroUsd + input.taxMicroUsd;
  const percent = (charged * BigInt(s.creemFeeBasisPoints) + 5_000n) / 10_000n;
  return percent + s.creemFeeFixedMicroUsd * BigInt(input.paymentCount);
}

/**
 * The part of Klecx's search cost the free tier covers: the month's first
 * 5,000 requests, at the month's average queries per request.
 */
export function searchFreeTierMicroUsd(
  searches: number,
  searchQueries: number
): bigint {
  if (searches <= 0 || searchQueries <= 0) return 0n;
  const requests = BigInt(searches);
  const free =
    requests < SEARCH_FREE_REQUESTS_PER_MONTH
      ? requests
      : SEARCH_FREE_REQUESTS_PER_MONTH;
  return (free * BigInt(searchQueries) * SEARCH_QUERY_MICRO_USD) / requests;
}

/** Stored bytes × $/GB-month, rounded to the micro-USD. */
export function storageEstimate(
  bytes: bigint | null,
  microUsdPerGb: bigint | null
): bigint | null {
  if (bytes === null || microUsdPerGb === null) return null;
  return (bytes * microUsdPerGb + BYTES_PER_GB / 2n) / BYTES_PER_GB;
}

export function applyFactor(estimate: bigint, f: Factor): bigint {
  return f.den === 0n ? estimate : (estimate * f.num + f.den / 2n) / f.den;
}

/** A factor as a plain number for display (e.g. 1.07). */
export function factorValue(f: Factor): number {
  return Number(f.num) / Number(f.den);
}

/** Invoices, recurring amounts and entered estimates of one vendor in one month. */
export function entriesForMonth(
  entries: EntryLite[],
  vendor: string,
  month: string
) {
  const mine = entries.filter((e) => e.vendorId === vendor);
  const invoices = mine.filter(
    (e) => e.kind === "invoice" && e.month === month
  );
  const recurring = mine.filter(
    (e) =>
      e.kind === "recurring" &&
      e.month <= month &&
      (e.endMonth === null || month <= e.endMonth)
  );
  const estimates = mine.filter(
    (e) => e.kind === "estimate" && e.month === month
  );
  // An estimate staff entered wins over the automatic Cloudinary one.
  const manual = estimates.filter((e) => e.source === "manual");
  const auto = estimates.filter((e) => e.source !== "manual");
  const chosen = manual.length ? manual : auto;
  return {
    invoiced: invoices.length
      ? sum(invoices.map((e) => e.amountMicroUsd))
      : null,
    recurring: recurring.length
      ? sum(recurring.map((e) => e.amountMicroUsd))
      : null,
    estimate: chosen.length ? sum(chosen.map((e) => e.amountMicroUsd)) : null,
    estimateSource: chosen.length
      ? manual.length
        ? ("manual" as const)
        : ("cloudinary_usage" as const)
      : null,
  };
}

/** The basic vendor line, before calibration across months. */
function vendorLine(
  vendor: VendorKey,
  fromEntries: ReturnType<typeof entriesForMonth>,
  computed: { estimate: bigint | null; source: VendorMonth["estimateSource"] }
): VendorMonth {
  const estimate = fromEntries.estimate ?? computed.estimate;
  const estimateSource =
    fromEntries.estimate !== null
      ? fromEntries.estimateSource
      : computed.source;
  const factor =
    fromEntries.invoiced !== null && estimate !== null && estimate > 0n
      ? { num: fromEntries.invoiced, den: estimate, month: "" }
      : null;
  return {
    vendor,
    invoiced: fromEntries.invoiced,
    recurring: fromEntries.recurring,
    estimate,
    estimateSource: estimate === null ? null : estimateSource,
    factor,
    calibrated: null,
    calibratedWith: null,
    amount: null,
    basis: null,
  };
}

function settle(line: VendorMonth, calibrate: boolean): VendorMonth {
  const pick: [bigint | null, Basis][] = [
    [line.invoiced, "invoiced"],
    [line.recurring, "recurring"],
    [calibrate ? line.calibrated : null, "calibrated"],
    [line.estimate, "estimated"],
  ];
  const found = pick.find(([v]) => v !== null);
  return { ...line, amount: found?.[0] ?? null, basis: found?.[1] ?? null };
}

export type BuildInput = {
  /** Newest first. */
  months: { month: string; complete: boolean; klecx: KlecxMonth | null }[];
  entries: EntryLite[];
  settingsFor: (month: string) => SettingsForMonth;
  budgetFor: (vendor: VendorKey, month: string) => bigint | null;
  /** Use calibrated estimates where no invoice or recurring amount exists. */
  calibrate: boolean;
};

/** The P&L of every month in `months` (newest first). */
export function buildPnl(input: BuildInput): MonthPnl[] {
  const { entries } = input;
  // Per month, every vendor's basic line.
  const lines = input.months.map(({ month, klecx }) => {
    const s = input.settingsFor(month);
    const byVendor = new Map<VendorKey, VendorMonth>();
    for (const vendor of VENDOR_KEYS) {
      const fromEntries = entriesForMonth(entries, vendor, month);
      let computed: {
        estimate: bigint | null;
        source: VendorMonth["estimateSource"];
      } = {
        estimate: null,
        source: null,
      };
      if (vendor === "ai_provider" && klecx) {
        computed = {
          estimate:
            klecx.providerCostMicroUsd -
            searchFreeTierMicroUsd(klecx.searches, klecx.searchQueries),
          source: "klecx",
        };
      } else if (vendor === "creem_fees" && klecx) {
        computed = {
          estimate:
            klecx.providerFeeMicroUsd ??
            paymentFeeEstimate(
              {
                grossMicroUsd: klecx.grossRevenueMicroUsd,
                taxMicroUsd: klecx.taxMicroUsd,
                paymentCount: klecx.paymentCount,
              },
              s
            ),
          source: "fee_rate",
        };
      } else if (vendor === "cloudinary") {
        const est = storageEstimate(
          klecx?.avgStoredBytes ?? null,
          s.storageMicroUsdPerGb
        );
        computed = {
          estimate: est,
          source: est === null ? null : "storage_rate",
        };
      }
      const line = vendorLine(vendor, fromEntries, computed);
      if (line.factor) line.factor.month = month;
      byVendor.set(vendor, line);
    }
    return byVendor;
  });

  // Calibration: each month's estimate × the latest factor of an earlier month.
  const order = input.months.map((m) => m.month);
  for (const vendor of VENDOR_KEYS) {
    for (let i = 0; i < order.length; i++) {
      const line = lines[i]!.get(vendor)!;
      if (line.invoiced !== null || line.estimate === null) continue;
      for (let j = i + 1; j < order.length; j++) {
        const earlier = lines[j]!.get(vendor)!.factor;
        if (earlier) {
          line.calibratedWith = earlier;
          line.calibrated = applyFactor(line.estimate, earlier);
          break;
        }
      }
    }
  }

  return input.months.map(({ month, complete, klecx }, i) => {
    const byVendor = lines[i]!;
    const settled = new Map(
      [...byVendor].map(([k, v]) => [k, settle(v, input.calibrate)])
    );
    const ai = settled.get("ai_provider")!;
    const feesVendor = settled.get("creem_fees")!;
    const others = VENDOR_KEYS.filter(
      (k) => k !== "ai_provider" && k !== "creem_fees"
    ).map((k) => settled.get(k)!);
    const otherVendorsTotal = sum(others.map((o) => o.amount ?? 0n));
    const grossRevenue = klecx?.grossRevenueMicroUsd ?? null;
    const refunds = klecx?.refundsMicroUsd ?? null;
    const fees = feesVendor.amount;
    const netRevenue =
      grossRevenue !== null && refunds !== null
        ? grossRevenue - refunds - (fees ?? 0n)
        : null;
    const budgets: Partial<Record<VendorKey, bigint>> = {};
    for (const v of VENDOR_KEYS) {
      const b = input.budgetFor(v, month);
      if (b !== null) budgets[v] = b;
    }
    return {
      month,
      complete,
      klecx,
      grossRevenue,
      refunds,
      fees,
      netRevenue,
      searchFreeTierMicroUsd: klecx
        ? searchFreeTierMicroUsd(klecx.searches, klecx.searchQueries)
        : null,
      ai,
      feesVendor,
      others,
      otherVendorsTotal,
      missing: others.filter((o) => o.amount === null).map((o) => o.vendor),
      contribution:
        netRevenue !== null && ai.amount !== null
          ? netRevenue - ai.amount - otherVendorsTotal
          : null,
      budgets,
    };
  });
}

/** Rows with `effectiveFrom` (yyyy-mm): the one in force in `month` (the latest not after it). */
export function inForce<T extends { effectiveFrom: string }>(
  rows: T[],
  month: string
): T | null {
  let best: T | null = null;
  for (const r of rows)
    if (
      r.effectiveFrom <= month &&
      (!best || r.effectiveFrom > best.effectiveFrom)
    )
      best = r;
  return best;
}
