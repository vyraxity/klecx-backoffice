/** @jest-environment jsdom */
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MetricsDashboard } from "@/components/metrics/metrics-dashboard";
import { LimitHitsFilters } from "@/components/metrics/limit-hits-filters";
import { CostRangePicker } from "@/components/costs/range-picker";
import { MAX_METRICS_DAYS, parseMetricsRangeParams } from "@/lib/metrics/ranges";
import type {
  KlecxLimitHits,
  KlecxMetrics,
} from "@/lib/schemas/klecx/metrics";

// Recharts' ResponsiveContainer expects ResizeObserver in jsdom.
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver =
    ResizeObserverStub as unknown as typeof ResizeObserver;
}

const pushMock = jest.fn();
jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock }),
  usePathname: () => "/operations/metrics",
  useSearchParams: () => new URLSearchParams("preset=7d"),
}));

beforeEach(() => {
  pushMock.mockReset();
});

const SAMPLE_METRICS: KlecxMetrics = {
  range: { from: "2026-12-11", to: "2026-12-18" },
  generations: {
    total: 420,
    completed: 405,
    failed: 12,
    successRate: 405 / 420,
    failuresByCategory: {
      provider_timeout: 7,
      rate_limited: 5,
    },
    byKind: {
      ask: { total: 240, completed: 234, failed: 5, providerUsd: 3.12 },
      summary: { total: 120, completed: 115, failed: 4, providerUsd: 1.44 },
      review: { total: 60, completed: 56, failed: 3, providerUsd: 1.98 },
    },
  },
  latencyMs: {
    "gemini-2.5-flash": {
      count: 300,
      firstTokenP50: 420,
      firstTokenP95: 980,
      totalP50: 2100,
      totalP95: 5400,
    },
    "gemini-2.5-pro": {
      count: 105,
      firstTokenP50: 840,
      firstTokenP95: 1900,
      totalP50: 4500,
      totalP95: 11200,
    },
  },
  daily: [
    {
      day: "2026-12-16",
      total: 200,
      completed: 194,
      failed: 5,
      cancelled: 1,
      providerUsd: 3.1,
      revenueUsd: 39.0,
    },
    {
      day: "2026-12-17",
      total: 220,
      completed: 211,
      failed: 7,
      cancelled: 2,
      providerUsd: 3.44,
      revenueUsd: 58.0,
    },
  ],
  cost: {
    providerUsd: 6.54,
    revenueUsd: 97.0,
    costToRevenue: 6.54 / 97.0,
  },
  plans: {
    PRO: {
      providerUsd: 4.5,
      revenueUsd: 78.0,
      creditsBurned: 900,
      creditsBurnedUsd: 18.0,
    },
    FREE: {
      providerUsd: 2.04,
      revenueUsd: 0,
      creditsBurned: 300,
      creditsBurnedUsd: 0,
    },
  },
  searches: {
    executed: 88,
    queries: 190,
    byDay: { "2026-12-16": 40, "2026-12-17": 48 },
    surchargeUsd: 0.44,
    providerUsd: 0.31,
    monthToDate: {
      month: "2026-12",
      requests: 1200,
      queries: 2800,
      freeRequests: 5000,
      freeRemaining: 3800,
    },
  },
  voice: {
    transcriptionSeconds: 1840,
    transcriptionUsd: 0.25,
    readAloudSeconds: 920,
    readAloudUsd: 0.14,
  },
  reviews: {
    count: 60,
    providerUsd: 1.98,
    avgUsd: 0.033,
  },
  asks: {
    generations: 240,
    workspaces: 64,
    perWorkspaceP50: 3,
    perWorkspaceMax: 24,
    depthDistribution: { "1": 18, "2-4": 26, "5-9": 12, "10+": 8 },
  },
  notes: {
    created: 145,
    workspaces: 42,
  },
  billing: {
    payments: 4,
    payers: 4,
    revenueUsd: 97.0,
    refunds: {
      count: 1,
      amountUsd: 19.0,
      firstPurchase: 1,
      renewal: 0,
      rate: 0.25,
    },
    disputes: {
      count: 0,
      rate: 0,
    },
    webhooks: {
      failed: 1,
      unprocessed: 2,
    },
  },
  funnel: {
    signups: 120,
    verified: 96,
    firstGeneration: 70,
    paid: 8,
  },
  limitHits: {
    SEARCH_CAP: { people: 2, hits: 9 },
    DAILY_CREDIT_CAP: { people: 1, hits: 4 },
  },
};

const SAMPLE_LIMIT_HITS: KlecxLimitHits = {
  range: { from: "2026-12-11", to: "2026-12-18" },
  items: [
    {
      id: "lh_1",
      day: "2026-12-17",
      userId: "user_demo_1",
      userEmail: "a•••@e•••.com",
      userEmailMasked: true,
      userName: null,
      plan: "PRO",
      kind: "SEARCH_CAP",
      count: 6,
      firstAt: "2026-12-17T09:00:00.000Z",
      lastAt: "2026-12-17T14:22:00.000Z",
    },
  ],
  topAccounts: [
    {
      userId: "user_demo_1",
      userEmail: "a•••@e•••.com",
      userEmailMasked: true,
      userName: null,
      plan: "PRO",
      totalHits: 6,
      daysHit: 1,
      kinds: ["SEARCH_CAP"],
      lastAt: "2026-12-17T14:22:00.000Z",
    },
  ],
  totals: { hits: 6, people: 1, rows: 1 },
  nextCursor: "next_tok",
  hasPii: false,
};

describe("<MetricsDashboard>", () => {
  const range = parseMetricsRangeParams(
    { preset: "7d" },
    new Date("2026-12-17T12:00:00Z")
  );

  it("renders every metric section, links costs to Costs, and toggles chart/table views", () => {
    render(
      <MetricsDashboard
        range={range}
        metrics={SAMPLE_METRICS}
        limitHits={SAMPLE_LIMIT_HITS}
        filters={{}}
        permissions={{
          canReadCosts: true,
          canReadUsers: true,
          canReadBilling: true,
        }}
      />
    );

    // Headline KPIs & sections
    expect(screen.getByText("AI calls")).toBeInTheDocument();
    expect(screen.getByText("Success rate")).toBeInTheDocument();
    expect(screen.getByText("AI provider cost")).toBeInTheDocument();
    expect(screen.getAllByText("Gross revenue").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Cost-to-revenue")).toBeInTheDocument();

    // Every major section present
    expect(screen.getByText("AI calls per day")).toBeInTheDocument();
    expect(screen.getByText("Calls by kind")).toBeInTheDocument();
    expect(screen.getByText("Failures by category")).toBeInTheDocument();
    expect(screen.getByText("Latency by model")).toBeInTheDocument();
    expect(
      screen.getByText("Provider cost vs gross revenue")
    ).toBeInTheDocument();
    expect(screen.getByText("By plan")).toBeInTheDocument();
    expect(screen.getByText("Web searches per day")).toBeInTheDocument();
    expect(screen.getByText("Voice & read-aloud")).toBeInTheDocument();
    expect(screen.getByText("Document reviews")).toBeInTheDocument();
    expect(screen.getByText("Notes")).toBeInTheDocument();
    expect(screen.getByText("Ask depth distribution")).toBeInTheDocument();
    expect(screen.getByText("Billing & webhooks")).toBeInTheDocument();
    expect(screen.getByText("Sign-up funnel")).toBeInTheDocument();
    expect(screen.getByText("Plan-limit hits")).toBeInTheDocument();
    expect(screen.getByText("Per-person plan-limit hits")).toBeInTheDocument();

    // Links to Costs pages & Billing events & Person detail
    expect(
      screen.getByRole("link", { name: /Open Costs summary/i })
    ).toHaveAttribute("href", "/costs?from=2026-12-11&to=2026-12-17");
    expect(
      screen.getByRole("link", { name: /Explore in Costs/i })
    ).toHaveAttribute(
      "href",
      "/costs/explorer?from=2026-12-11&to=2026-12-17&by=kind"
    );
    expect(
      screen.getByRole("link", { name: /Plan unit economics/i })
    ).toHaveAttribute("href", "/costs/plans?from=2026-12-11&to=2026-12-17");
    expect(
      screen.getByRole("link", { name: /Billing events/i })
    ).toHaveAttribute("href", "/billing/events");

    // Masked PII notice and next-page link
    expect(
      screen.getByText(/Emails are masked; names require the users\.pii/i)
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Next page/i })).toHaveAttribute(
      "href",
      "/operations/metrics?preset=7d&cursor=next_tok"
    );

    // Every chart card toggles to an accessible HTML table
    const tableButtons = screen.getAllByRole("button", { name: "Table" });
    expect(tableButtons.length).toBe(6);
    for (const btn of tableButtons) {
      fireEvent.click(btn);
      expect(btn).toHaveAttribute("aria-pressed", "true");
    }
    // Latency table row visible after toggling
    expect(screen.getByText("420 ms")).toBeInTheDocument();
    expect(screen.getByText("Signed up")).toBeInTheDocument();
  });
});

describe("<LimitHitsFilters> and 92-day <CostRangePicker>", () => {
  it("submits kind and userId filters and clears cursor", () => {
    const onNavigate = jest.fn();
    render(<LimitHitsFilters onNavigate={onNavigate} />);

    fireEvent.change(screen.getByLabelText("Limit kind"), {
      target: { value: "VOICE_CAP" },
    });
    expect(onNavigate).toHaveBeenCalledWith(
      "/operations/metrics?preset=7d&kind=VOICE_CAP"
    );

    const form = screen.getByRole("form", { name: "Filter plan-limit hits" });
    fireEvent.change(within(form).getByLabelText("Person ID"), {
      target: { value: "usr_42" },
    });
    fireEvent.submit(form);
    expect(onNavigate).toHaveBeenLastCalledWith(
      "/operations/metrics?preset=7d&kind=VOICE_CAP&userId=usr_42"
    );
  });

  it("rejects custom ranges over 92 days on Metrics", () => {
    const range = parseMetricsRangeParams(
      { preset: "30d" },
      new Date("2026-12-17T12:00:00Z")
    );
    const onNavigate = jest.fn();
    render(
      <CostRangePicker
        range={range}
        maxDays={MAX_METRICS_DAYS}
        onNavigate={onNavigate}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /Custom/i }));
    fireEvent.change(screen.getByLabelText("From (UTC)"), {
      target: { value: "2026-01-01" },
    });
    fireEvent.change(screen.getByLabelText("To (UTC)"), {
      target: { value: "2026-12-17" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Apply range" }));
    expect(
      screen.getByText(`Range can be at most ${MAX_METRICS_DAYS} days.`)
    ).toBeInTheDocument();
    expect(onNavigate).not.toHaveBeenCalled();
  });
});
