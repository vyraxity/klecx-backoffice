/** @jest-environment jsdom */
import { fireEvent, render, screen, within } from "@testing-library/react";
import { CostSummaryChart } from "@/components/costs/cost-summary-chart";
import { CostExplorerView } from "@/components/costs/cost-explorer-view";
import { CostRangePicker } from "@/components/costs/range-picker";
import { SearchFreeTierCard } from "@/components/costs/search-free-tier-card";
import { WhatIfSimulator } from "@/components/costs/what-if-simulator";
import { TopAccountsChart } from "@/components/costs/top-accounts-chart";
import { isNavItemActive } from "@/components/layout/sidebar-nav";
import type {
  KlecxCostBreakdown,
  KlecxCostTimeseries,
  KlecxCostUnitEconomics,
  KlecxTopAccountRow,
} from "@/lib/schemas/klecx/costs";

// Mock Next navigation hooks for client components.
const mockPush = jest.fn();
jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
  usePathname: () => "/costs/explorer",
  useSearchParams: () => new URLSearchParams("preset=30d&by=kind"),
}));

// Recharts ResponsiveContainer relies on ResizeObserver in browser layouts.
beforeAll(() => {
  global.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

beforeEach(() => {
  mockPush.mockReset();
});

const SAMPLE_TIMESERIES: KlecxCostTimeseries = {
  range: { from: "2026-12-01", to: "2026-12-02", days: 2 },
  groupBy: "kind",
  days: [
    {
      day: "2026-12-01",
      calls: 100,
      failedCalls: 2,
      inputTokens: 200_000,
      outputTokens: 100_000,
      thoughtTokens: 0,
      audioInputTokens: 0,
      searches: 10,
      searchQueries: 12,
      audioSeconds: 0,
      images: 5,
      providerCostMicroUsd: 2_500_000,
      creditsCharged: 1_200,
      listValueMicroUsd: 2_400_000,
      realizedValueMicroUsd: 6_000_000,
      marginMicroUsd: 3_500_000,
      grossRevenueMicroUsd: 10_000_000,
      refundsMicroUsd: 0,
      groups: {
        TEXT: {
          calls: 95,
          failedCalls: 2,
          inputTokens: 200_000,
          outputTokens: 100_000,
          thoughtTokens: 0,
          audioInputTokens: 0,
          searches: 10,
          searchQueries: 12,
          audioSeconds: 0,
          images: 0,
          providerCostMicroUsd: 2_165_000,
          creditsCharged: 1_030,
          listValueMicroUsd: 2_060_000,
          realizedValueMicroUsd: 5_150_000,
          marginMicroUsd: 2_985_000,
        },
        IMAGE: {
          calls: 5,
          failedCalls: 0,
          inputTokens: 0,
          outputTokens: 0,
          thoughtTokens: 0,
          audioInputTokens: 0,
          searches: 0,
          searchQueries: 0,
          audioSeconds: 0,
          images: 5,
          providerCostMicroUsd: 335_000,
          creditsCharged: 170,
          listValueMicroUsd: 340_000,
          realizedValueMicroUsd: 850_000,
          marginMicroUsd: 515_000,
        },
      },
    },
    {
      day: "2026-12-02",
      calls: 80,
      failedCalls: 0,
      inputTokens: 150_000,
      outputTokens: 80_000,
      thoughtTokens: 0,
      audioInputTokens: 0,
      searches: 8,
      searchQueries: 10,
      audioSeconds: 0,
      images: 0,
      providerCostMicroUsd: 1_800_000,
      creditsCharged: 900,
      listValueMicroUsd: 1_800_000,
      realizedValueMicroUsd: 4_500_000,
      marginMicroUsd: 2_700_000,
      grossRevenueMicroUsd: 0,
      refundsMicroUsd: 0,
      groups: {
        TEXT: {
          calls: 80,
          failedCalls: 0,
          inputTokens: 150_000,
          outputTokens: 80_000,
          thoughtTokens: 0,
          audioInputTokens: 0,
          searches: 8,
          searchQueries: 10,
          audioSeconds: 0,
          images: 0,
          providerCostMicroUsd: 1_800_000,
          creditsCharged: 900,
          listValueMicroUsd: 1_800_000,
          realizedValueMicroUsd: 4_500_000,
          marginMicroUsd: 2_700_000,
        },
      },
    },
  ],
};

const SAMPLE_BREAKDOWN: KlecxCostBreakdown = {
  range: { from: "2026-12-01", to: "2026-12-02", days: 2 },
  by: "kind",
  totals: {
    calls: 180,
    failedCalls: 2,
    inputTokens: 350_000,
    outputTokens: 180_000,
    thoughtTokens: 0,
    audioInputTokens: 0,
    searches: 18,
    searchQueries: 22,
    audioSeconds: 0,
    images: 5,
    providerCostMicroUsd: 4_300_000,
    creditsCharged: 2_100,
    listValueMicroUsd: 4_200_000,
    realizedValueMicroUsd: 10_500_000,
    marginMicroUsd: 6_200_000,
    marginPct: 0.5905,
    listMarginPct: -0.0238,
  },
  rows: [
    {
      key: "TEXT",
      calls: 175,
      failedCalls: 2,
      inputTokens: 350_000,
      outputTokens: 180_000,
      thoughtTokens: 0,
      audioInputTokens: 0,
      searches: 18,
      searchQueries: 22,
      audioSeconds: 0,
      images: 0,
      providerCostMicroUsd: 3_965_000,
      creditsCharged: 1_930,
      listValueMicroUsd: 3_860_000,
      realizedValueMicroUsd: 9_650_000,
      marginMicroUsd: 5_685_000,
      avgCostPerCallMicroUsd: 22_657,
      costPer1kOutputTokensMicroUsd: 22_028,
      marginPct: 0.5891,
      listMarginPct: -0.0272,
      costSharePct: 0.9221,
    },
    {
      key: "IMAGE",
      calls: 5,
      failedCalls: 0,
      inputTokens: 0,
      outputTokens: 0,
      thoughtTokens: 0,
      audioInputTokens: 0,
      searches: 0,
      searchQueries: 0,
      audioSeconds: 0,
      images: 5,
      providerCostMicroUsd: 335_000,
      creditsCharged: 170,
      listValueMicroUsd: 340_000,
      realizedValueMicroUsd: 850_000,
      marginMicroUsd: 515_000,
      avgCostPerCallMicroUsd: 67_000,
      costPer1kOutputTokensMicroUsd: null,
      marginPct: 0.6059,
      listMarginPct: 0.0147,
      costSharePct: 0.0779,
    },
  ],
};

describe("Cost dashboard UI components", () => {
  it("CostSummaryChart toggles between Chart and Table views with formatted UTC data", () => {
    render(<CostSummaryChart timeseries={SAMPLE_TIMESERIES} />);
    const chartBtn = screen.getByRole("button", { name: "Chart" });
    const tableBtn = screen.getByRole("button", { name: "Table" });

    expect(chartBtn).toHaveAttribute("aria-pressed", "true");
    expect(tableBtn).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(tableBtn);
    expect(tableBtn).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("2026-12-01")).toBeInTheDocument();
    expect(screen.getByText("$2.50")).toBeInTheDocument();
    expect(screen.getByText("$6.00")).toBeInTheDocument();
  });

  it("CostExplorerView switches group/metric, sorts columns, toggles table view, and builds CSV link", () => {
    const onNavigate = jest.fn();
    render(
      <CostExplorerView
        range={{
          preset: "30d",
          from: "2026-12-01",
          to: "2026-12-02",
          days: 2,
        }}
        by="kind"
        metric="providerCost"
        sortKey="providerCost"
        sortDir="desc"
        breakdown={SAMPLE_BREAKDOWN}
        timeseries={SAMPLE_TIMESERIES}
        onNavigate={onNavigate}
      />
    );

    const exportLink = screen.getByRole("link", { name: /Export CSV/i });
    expect(exportLink).toHaveAttribute(
      "href",
      "/api/costs/export?from=2026-12-01&to=2026-12-02&by=kind&sort=providerCost&dir=desc"
    );

    // Switch grouping to Model
    fireEvent.click(screen.getByRole("button", { name: "Model" }));
    expect(onNavigate).toHaveBeenCalledWith(expect.stringContaining("by=model"));

    // Sort by Calls
    fireEvent.click(screen.getByRole("button", { name: "Calls" }));
    expect(onNavigate).toHaveBeenCalledWith(
      expect.stringContaining("sort=calls")
    );

    // Toggle chart to table view
    fireEvent.click(screen.getByRole("button", { name: "Table" }));
    expect(screen.getByText("2026-12-02")).toBeInTheDocument();
  });

  it("WhatIfSimulator recomputes monthly margins live in the browser and resets cleanly", () => {
    const unitEconomics: KlecxCostUnitEconomics = {
      range: { from: "2026-11-12", to: "2026-12-11", days: 30 },
      rows: [
        {
          plan: "LITE",
          interval: "month",
          planPriceMonthlyMicroUsd: 5_000_000,
          planCreditsPerMonth: 1_000,
          payingAccounts: 100,
          activeAccounts: 80,
          grossRevenueMicroUsd: 500_000_000,
          refundsMicroUsd: 0,
          netRevenueBeforeFeesMicroUsd: 500_000_000,
          paymentCount: 100,
          revenuePerAccountMicroUsd: 5_000_000,
          totalProviderCostMicroUsd: 100_000_000,
          totalRealizedValueMicroUsd: 250_000_000,
          totalCreditsCharged: 50_000,
          providerCostMeanMicroUsd: 1_250_000,
          providerCostMedianMicroUsd: 1_000_000,
          providerCostP95MicroUsd: 3_000_000,
          marginPerAccountMicroUsd: 3_750_000,
          realizedMarginPerAccountMicroUsd: 1_875_000,
          accountsOverPaymentCount: 2,
        },
      ],
    };
    const modelBreakdown: KlecxCostBreakdown = {
      range: { from: "2026-11-12", to: "2026-12-11", days: 30 },
      by: "model",
      totals: {
        calls: 1_000,
        failedCalls: 0,
        inputTokens: 40_000_000,
        outputTokens: 20_000_000,
        thoughtTokens: 0,
        audioInputTokens: 0,
        searches: 0,
        searchQueries: 0,
        audioSeconds: 0,
        images: 0,
        providerCostMicroUsd: 105_000_000,
        creditsCharged: 50_000,
        listValueMicroUsd: 100_000_000,
        realizedValueMicroUsd: 250_000_000,
        marginMicroUsd: 145_000_000,
        marginPct: 0.58,
        listMarginPct: -0.05,
      },
      rows: [
        {
          key: "text-standard",
          calls: 1_000,
          failedCalls: 0,
          inputTokens: 40_000_000,
          outputTokens: 20_000_000,
          thoughtTokens: 0,
          audioInputTokens: 0,
          searches: 0,
          searchQueries: 0,
          audioSeconds: 0,
          images: 0,
          providerCostMicroUsd: 105_000_000,
          creditsCharged: 50_000,
          listValueMicroUsd: 100_000_000,
          realizedValueMicroUsd: 250_000_000,
          marginMicroUsd: 145_000_000,
          avgCostPerCallMicroUsd: 105_000,
          costPer1kOutputTokensMicroUsd: 5_250,
          marginPct: 0.58,
          listMarginPct: -0.05,
          costSharePct: 1,
        },
      ],
    };

    render(
      <WhatIfSimulator
        baselineUnitEconomics={unitEconomics}
        baselineModelBreakdown={modelBreakdown}
      />
    );

    const totals = screen.getByTestId("whatif-totals");
    expect(within(totals).getByText("+$400.00")).toBeInTheDocument();

    // Double plan price $5 → $10: MRR becomes $1,000, sub margin becomes +$900.00
    const priceInput = screen.getByLabelText(/Effective monthly price/i);
    fireEvent.change(priceInput, { target: { value: "10" } });
    expect(within(totals).getByText("+$900.00")).toBeInTheDocument();

    // Apply Jan 2027 provider prices (text-standard doubles → cost factor 2.00×)
    fireEvent.click(
      screen.getByRole("button", { name: /Apply Jan 2027 provider prices/i })
    );
    expect(screen.getByText(/Cost factor: 2\.00×/)).toBeInTheDocument();
    expect(within(totals).getByText("+$800.00")).toBeInTheDocument();

    // Reset restores baseline (+$400.00, 1.00×)
    fireEvent.click(screen.getByRole("button", { name: /Reset/i }));
    expect(screen.getByText(/Cost factor: 1\.00×/)).toBeInTheDocument();
    expect(within(totals).getByText("+$400.00")).toBeInTheDocument();
  });

  it("SearchFreeTierCard displays monthly 5,000 free tier and 1,500 daily cap", () => {
    render(
      <SearchFreeTierCard
        searches={{
          month: "2026-12",
          monthToDateRequests: 1_250,
          monthToDateQueries: 1_800,
          freeRequestsPerMonth: 5_000,
          freeRequestsRemaining: 3_750,
          today: "2026-12-11",
          todayRequests: 150,
          dailyRequestCap: 1_500,
        }}
      />
    );
    expect(screen.getByText("3,750 free left")).toBeInTheDocument();
    expect(screen.getByText("1,350 remaining")).toBeInTheDocument();
    expect(screen.getAllByRole("progressbar")).toHaveLength(2);
  });

  it("CostRangePicker navigates presets and validates custom ranges", () => {
    const onNavigate = jest.fn();
    render(
      <CostRangePicker
        range={{
          preset: "30d",
          from: "2026-11-12",
          to: "2026-12-11",
          days: 30,
        }}
        onNavigate={onNavigate}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "7 days" }));
    expect(onNavigate).toHaveBeenCalledWith(expect.stringContaining("preset=7d"));

    fireEvent.click(screen.getByRole("button", { name: "Custom" }));
    fireEvent.change(screen.getByLabelText("From (UTC)"), {
      target: { value: "2026-12-10" },
    });
    fireEvent.change(screen.getByLabelText("To (UTC)"), {
      target: { value: "2026-12-01" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Apply range" }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "End date must be on or after start date."
    );
  });

  it("TopAccountsChart respects PII hiding in table view and isNavItemActive supports exact match", () => {
    const accounts: KlecxTopAccountRow[] = [
      {
        billedAccountId: "acct_1",
        userId: "user_1",
        email: null,
        plan: "PRO",
        interval: "month",
        calls: 500,
        providerCostMicroUsd: 12_000_000,
        creditsCharged: 2_000,
        listValueMicroUsd: 4_000_000,
        realizedValueMicroUsd: 9_700_000,
        marginMicroUsd: -2_300_000,
      },
    ];
    render(<TopAccountsChart accounts={accounts} hasPii={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Table" }));
    expect(screen.getByText("#1 user_1")).toBeInTheDocument();
    expect(screen.getByText("-$2.30")).toBeInTheDocument();

    expect(isNavItemActive("/costs", "/costs", true)).toBe(true);
    expect(isNavItemActive("/costs/explorer", "/costs", true)).toBe(false);
    expect(isNavItemActive("/costs/explorer", "/costs/explorer")).toBe(true);
  });
});
