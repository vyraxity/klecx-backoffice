/** @jest-environment jsdom */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { BudgetsView } from "@/components/costs/budgets-view";

const mockRefresh = jest.fn();
const mockSetBudget = jest.fn();
const mockSyncAi = jest.fn();

jest.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mockRefresh }),
}));

jest.mock("@/app/(console)/costs/actions", () => ({
  setVendorBudgetAction: (...args: unknown[]) => mockSetBudget(...args),
  syncAiBudgetAction: (...args: unknown[]) => mockSyncAi(...args),
}));

jest.mock("@/app/(console)/actions", () => ({
  stepUpAction: jest.fn(async () => ({ ok: true })),
}));

beforeEach(() => {
  mockRefresh.mockReset();
  mockSetBudget.mockReset();
  mockSyncAi.mockReset();
});

describe("BudgetsView (Step 3.5)", () => {
  const sampleVendors = [
    {
      vendor: "ai_provider",
      name: "AI provider",
      currentBudgetMicroUsd: "100000000", // $100
      currentSpendMicroUsd: "120000000", // $120 → Over (120%)
      spendBasis: "estimate",
      upcoming: [{ effectiveFrom: "2027-01", amountMicroUsd: "150000000" }],
    },
    {
      vendor: "vercel",
      name: "Vercel (hosting)",
      currentBudgetMicroUsd: null,
      currentSpendMicroUsd: "20000000",
      spendBasis: "recurring",
      upcoming: [],
    },
  ];

  it("renders sync status, utilization badges, inline editor, and manual Klecx sync", async () => {
    mockSetBudget.mockResolvedValue({
      ok: true,
      value: { klecxSync: "synced" },
    });
    mockSyncAi.mockResolvedValue({
      ok: true,
      value: {
        monthlyAiBudgetMicroUsd: 100_000_000,
        updatedAt: "2026-12-17T12:00:00.000Z",
      },
    });

    render(
      <BudgetsView
        month="2026-12"
        vendors={sampleVendors}
        aiSync={{
          backofficeMicroUsd: "100000000",
          klecxMicroUsd: null,
          klecxUpdatedAt: null,
          inSync: false,
          errorMessage: null,
        }}
      />
    );

    expect(screen.getByText("Out of sync")).toBeInTheDocument();
    expect(screen.getByText("Over (120%)")).toBeInTheDocument();

    // Trigger manual sync to Klecx.
    fireEvent.click(
      screen.getByRole("button", { name: "Sync AI budget to Klecx" })
    );
    await waitFor(() => {
      expect(mockSyncAi).toHaveBeenCalledTimes(1);
    });
    expect(await screen.findByText("Synced to Klecx.")).toBeInTheDocument();
    expect(mockRefresh).toHaveBeenCalledTimes(1);

    // Open inline budget editor for AI provider and save.
    const editButtons = screen.getAllByRole("button", { name: "Edit budget" });
    fireEvent.click(editButtons[0]!);

    const amountInput = screen.getByLabelText("Budget in USD per month");
    expect(amountInput).toHaveValue("100");
    fireEvent.change(amountInput, { target: { value: "200" } });

    const reasonInput = screen.getByLabelText(/Reason/i);
    fireEvent.change(reasonInput, {
      target: { value: "Increase AI budget for holiday usage" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Save budget" }));

    await waitFor(() => {
      expect(mockSetBudget).toHaveBeenCalledWith({
        vendor: "ai_provider",
        effectiveFrom: "2026-12",
        amountUsd: "200",
        reason: "Increase AI budget for holiday usage",
      });
    });
    expect(
      await screen.findByText("Saved and synced to Klecx.")
    ).toBeInTheDocument();
    expect(mockRefresh).toHaveBeenCalledTimes(2);
  });
});
