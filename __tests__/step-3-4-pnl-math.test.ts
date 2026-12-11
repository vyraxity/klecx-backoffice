import {
  applyFactor,
  buildPnl,
  entriesForMonth,
  inForce,
  paymentFeeEstimate,
  searchFreeTierMicroUsd,
  storageEstimate,
  type EntryLite,
  type KlecxMonth,
} from "@/lib/costs/pnl";
import {
  addMonths,
  isMonth,
  lastDayOf,
  monthRangeUntil,
  monthsBack,
} from "@/lib/costs/months";
import {
  microToUsdInput,
  parseOriginalAmount,
  parsePercentToBasisPoints,
  parseUsdToMicro,
} from "@/lib/costs/input";
import { DEFAULT_COST_SETTINGS } from "@/lib/costs/vendors";

/** Guide Step 3.4 / A5 §4–6: the monthly P&L's arithmetic, in integer micro-USD. */

const USD = (n: number) => BigInt(Math.round(n * 1_000_000));

function klecx(over: Partial<KlecxMonth> = {}): KlecxMonth {
  return {
    grossRevenueMicroUsd: 0n,
    taxMicroUsd: 0n,
    refundsMicroUsd: 0n,
    providerFeeMicroUsd: null,
    paymentCount: 0,
    providerCostMicroUsd: 0n,
    searches: 0,
    searchQueries: 0,
    realizedValueMicroUsd: 0n,
    breakageMicroUsd: 0n,
    creditsCharged: 0,
    avgStoredBytes: null,
    ...over,
  };
}

const entry = (
  e: Partial<EntryLite> &
    Pick<EntryLite, "vendorId" | "kind" | "month" | "amountMicroUsd">
): EntryLite => ({
  source: "manual",
  endMonth: null,
  ...e,
});

describe("months", () => {
  it("adds, lists and bounds months in UTC", () => {
    expect(addMonths("2026-01", -1)).toBe("2025-12");
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(monthsBack("2026-02", 3)).toEqual(["2026-02", "2026-01", "2025-12"]);
    expect(lastDayOf("2028-02")).toBe("2028-02-29");
    expect(isMonth("2026-13")).toBe(false);
    expect(monthRangeUntil("2026-12", "2026-12-11")).toEqual({
      from: "2026-12-01",
      to: "2026-12-11",
      complete: false,
    });
    expect(monthRangeUntil("2026-11", "2026-12-11")).toEqual({
      from: "2026-11-01",
      to: "2026-11-30",
      complete: true,
    });
    expect(monthRangeUntil("2027-01", "2026-12-11")).toBeNull();
  });
});

describe("input parsing", () => {
  it("reads USD amounts exactly", () => {
    expect(parseUsdToMicro("125.50")).toBe(125_500_000n);
    expect(parseUsdToMicro("$1,234.000001")).toBe(1_234_000_001n);
    expect(parseUsdToMicro("-3")).toBeNull();
    expect(parseUsdToMicro("1.0000001")).toBeNull();
    expect(parseUsdToMicro("abc")).toBeNull();
    expect(microToUsdInput(400_000n)).toBe("0.4");
    expect(microToUsdInput(12_000_000n)).toBe("12");
  });
  it("reads percents and invoice amounts", () => {
    expect(parsePercentToBasisPoints("3.9")).toBe(390);
    expect(parsePercentToBasisPoints("3.9 %")).toBe(390);
    expect(parsePercentToBasisPoints("101")).toBeNull();
    expect(parseOriginalAmount("250,000.00")).toBe("250000.00");
    expect(parseOriginalAmount("1e5")).toBeNull();
  });
});

describe("estimates", () => {
  it("Creem fee: 3.9 % of what buyers paid (tax included) + $0.40 per payment", () => {
    // 10 payments of $10 + $2.10 tax each → 3.9 % × 121 = 4.719, + 4.00.
    expect(
      paymentFeeEstimate(
        { grossMicroUsd: USD(100), taxMicroUsd: USD(21), paymentCount: 10 },
        DEFAULT_COST_SETTINGS
      )
    ).toBe(USD(8.719));
  });

  it("search free tier: the first 5,000 requests at the month's queries per request", () => {
    expect(searchFreeTierMicroUsd(0, 0)).toBe(0n);
    // 1,000 requests, 2,000 queries: all free → 2,000 × $0.014 = $28.
    expect(searchFreeTierMicroUsd(1_000, 2_000)).toBe(USD(28));
    // 10,000 requests, 15,000 queries: half free → 7,500 × $0.014 = $105.
    expect(searchFreeTierMicroUsd(10_000, 15_000)).toBe(USD(105));
  });

  it("storage: bytes × $/GB-month", () => {
    expect(storageEstimate(5_000_000_000n, USD(0.02))).toBe(USD(0.1));
    expect(storageEstimate(null, USD(0.02))).toBeNull();
    expect(storageEstimate(1n, null)).toBeNull();
  });

  it("applies a factor with rounding", () => {
    expect(
      applyFactor(USD(100), { num: USD(107), den: USD(100), month: "x" })
    ).toBe(USD(107));
    expect(applyFactor(10n, { num: 1n, den: 3n, month: "x" })).toBe(3n);
  });
});

describe("entries for a month", () => {
  const entries = [
    entry({
      vendorId: "vercel",
      kind: "recurring",
      month: "2026-01",
      amountMicroUsd: USD(20),
    }),
    entry({
      vendorId: "vercel",
      kind: "recurring",
      month: "2026-03",
      endMonth: "2026-04",
      amountMicroUsd: USD(5),
    }),
    entry({
      vendorId: "vercel",
      kind: "invoice",
      month: "2026-05",
      amountMicroUsd: USD(24),
    }),
    entry({
      vendorId: "cloudinary",
      kind: "estimate",
      source: "cloudinary_usage",
      month: "2026-05",
      amountMicroUsd: USD(3),
    }),
    entry({
      vendorId: "cloudinary",
      kind: "estimate",
      month: "2026-06",
      amountMicroUsd: USD(9),
    }),
    entry({
      vendorId: "cloudinary",
      kind: "estimate",
      source: "cloudinary_usage",
      month: "2026-06",
      amountMicroUsd: USD(3),
    }),
  ];

  it("sums recurring entries in force and stops at their end month", () => {
    expect(entriesForMonth(entries, "vercel", "2025-12").recurring).toBeNull();
    expect(entriesForMonth(entries, "vercel", "2026-03").recurring).toBe(
      USD(25)
    );
    expect(entriesForMonth(entries, "vercel", "2026-05")).toMatchObject({
      recurring: USD(20),
      invoiced: USD(24),
    });
  });

  it("prefers a staff estimate over the automatic Cloudinary one", () => {
    expect(entriesForMonth(entries, "cloudinary", "2026-05")).toMatchObject({
      estimate: USD(3),
      estimateSource: "cloudinary_usage",
    });
    expect(entriesForMonth(entries, "cloudinary", "2026-06")).toMatchObject({
      estimate: USD(9),
      estimateSource: "manual",
    });
  });
});

describe("buildPnl", () => {
  const settings = () => ({
    ...DEFAULT_COST_SETTINGS,
    storageMicroUsdPerGb: USD(0.02),
  });
  const base = {
    settingsFor: settings,
    budgetFor: () => null,
  };

  it("follows A5 §4: gross − refunds − fees = net; net − AI − other vendors = contribution", () => {
    const [m] = buildPnl({
      ...base,
      calibrate: false,
      months: [
        {
          month: "2026-11",
          complete: true,
          klecx: klecx({
            grossRevenueMicroUsd: USD(1000),
            taxMicroUsd: USD(100),
            refundsMicroUsd: USD(50),
            paymentCount: 100,
            providerCostMicroUsd: USD(300),
            searches: 1_000,
            searchQueries: 1_000,
            avgStoredBytes: 50_000_000_000n,
          }),
        },
      ],
      entries: [
        entry({
          vendorId: "vercel",
          kind: "recurring",
          month: "2026-01",
          amountMicroUsd: USD(20),
        }),
        entry({
          vendorId: "database",
          kind: "invoice",
          month: "2026-11",
          amountMicroUsd: USD(30),
        }),
      ],
    });
    // Fees: 3.9 % × 1,100 = 42.90, + 100 × 0.40 = 40 → 82.90.
    expect(m!.fees).toBe(USD(82.9));
    expect(m!.feesVendor.basis).toBe("estimated");
    expect(m!.netRevenue).toBe(USD(1000 - 50 - 82.9));
    // AI: 300 − 1,000 free queries × $0.014.
    expect(m!.searchFreeTierMicroUsd).toBe(USD(14));
    expect(m!.ai).toMatchObject({
      amount: USD(286),
      basis: "estimated",
      estimateSource: "klecx",
    });
    // Other vendors: Vercel 20 (recurring) + database 30 (invoiced) + Cloudinary 50 GB × 0.02 = 1.
    const cloudinary = m!.others.find((o) => o.vendor === "cloudinary")!;
    expect(cloudinary).toMatchObject({
      amount: USD(1),
      basis: "estimated",
      estimateSource: "storage_rate",
    });
    expect(m!.otherVendorsTotal).toBe(USD(51));
    expect(m!.contribution).toBe(USD(1000 - 50 - 82.9 - 286 - 51));
    expect(m!.missing).toEqual([
      "resend",
      "upstash",
      "sentry",
      "domains",
      "other",
    ]);
  });

  it("uses the invoice over the estimate, computes the factor, and calibrates later months only when asked", () => {
    const months = [
      {
        month: "2026-12",
        complete: false,
        klecx: klecx({ providerCostMicroUsd: USD(200) }),
      },
      {
        month: "2026-11",
        complete: true,
        klecx: klecx({ providerCostMicroUsd: USD(100) }),
      },
    ];
    const entries = [
      entry({
        vendorId: "ai_provider",
        kind: "invoice",
        month: "2026-11",
        amountMicroUsd: USD(110),
      }),
    ];
    const plain = buildPnl({ ...base, months, entries, calibrate: false });
    expect(plain[1]!.ai).toMatchObject({
      amount: USD(110),
      basis: "invoiced",
      estimate: USD(100),
    });
    expect(plain[1]!.ai.factor).toEqual({
      num: USD(110),
      den: USD(100),
      month: "2026-11",
    });
    // December: no invoice → estimate in the P&L; the calibrated value is shown next to it.
    expect(plain[0]!.ai).toMatchObject({
      amount: USD(200),
      basis: "estimated",
      calibrated: USD(220),
    });
    expect(plain[0]!.ai.calibratedWith?.month).toBe("2026-11");

    const calibrated = buildPnl({ ...base, months, entries, calibrate: true });
    expect(calibrated[0]!.ai).toMatchObject({
      amount: USD(220),
      basis: "calibrated",
    });
    expect(calibrated[0]!.contribution).toBe(-USD(220));
  });

  it("uses the payment provider's own fee when Klecx reports one, and an entered invoice over both", () => {
    const months = [
      {
        month: "2026-11",
        complete: true,
        klecx: klecx({
          grossRevenueMicroUsd: USD(100),
          paymentCount: 5,
          providerFeeMicroUsd: USD(4),
        }),
      },
    ];
    expect(
      buildPnl({ ...base, months, entries: [], calibrate: false })[0]!.fees
    ).toBe(USD(4));
    const withInvoice = buildPnl({
      ...base,
      months,
      calibrate: false,
      entries: [
        entry({
          vendorId: "creem_fees",
          kind: "invoice",
          month: "2026-11",
          amountMicroUsd: USD(6.5),
        }),
      ],
    });
    expect(withInvoice[0]!.fees).toBe(USD(6.5));
    expect(withInvoice[0]!.feesVendor.factor).toEqual({
      num: USD(6.5),
      den: USD(4),
      month: "2026-11",
    });
  });

  it("without Klecx's numbers: no revenue or contribution, but entries still count", () => {
    const [m] = buildPnl({
      ...base,
      calibrate: false,
      months: [{ month: "2026-11", complete: true, klecx: null }],
      entries: [
        entry({
          vendorId: "vercel",
          kind: "invoice",
          month: "2026-11",
          amountMicroUsd: USD(20),
        }),
      ],
    });
    expect(m!.grossRevenue).toBeNull();
    expect(m!.netRevenue).toBeNull();
    expect(m!.contribution).toBeNull();
    expect(m!.ai.amount).toBeNull();
    expect(m!.otherVendorsTotal).toBe(USD(20));
  });

  it("reads budgets for each month", () => {
    const [m] = buildPnl({
      settingsFor: settings,
      budgetFor: (v) => (v === "ai_provider" ? USD(500) : null),
      calibrate: false,
      months: [{ month: "2026-11", complete: true, klecx: null }],
      entries: [],
    });
    expect(m!.budgets).toEqual({ ai_provider: USD(500) });
  });
});

describe("inForce (settings and budgets history)", () => {
  const rows = [
    { effectiveFrom: "2026-01", v: 1 },
    { effectiveFrom: "2026-06", v: 2 },
  ];
  it("picks the latest row not after the month", () => {
    expect(inForce(rows, "2025-12")).toBeNull();
    expect(inForce(rows, "2026-05")?.v).toBe(1);
    expect(inForce(rows, "2026-06")?.v).toBe(2);
    expect(inForce(rows, "2027-01")?.v).toBe(2);
  });
});
