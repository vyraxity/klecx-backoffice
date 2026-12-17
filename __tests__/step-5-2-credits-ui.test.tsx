/** @jest-environment jsdom */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AdjustCreditsButton } from "@/components/people/adjust-credits-button";
import { RunAdjustmentButton } from "@/components/people/run-adjustment-button";
import {
  adjustCreditsAction,
  runApprovedAdjustmentAction,
} from "@/app/(console)/people/[userId]/credit-actions";

const mockRefresh = jest.fn();
jest.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mockRefresh, push: jest.fn() }),
  usePathname: () => "/people/usr_1/credits",
  useSearchParams: () => new URLSearchParams(),
}));
jest.mock("@/app/(console)/people/[userId]/credit-actions", () => ({
  adjustCreditsAction: jest.fn(),
  runApprovedAdjustmentAction: jest.fn(),
}));
jest.mock("@/app/(console)/actions", () => ({
  stepUpAction: jest.fn(async () => ({ ok: true })),
}));

const adjust = adjustCreditsAction as jest.Mock;
const runAction = runApprovedAdjustmentAction as jest.Mock;

beforeAll(() => {
  if (!globalThis.crypto?.randomUUID) {
    Object.defineProperty(globalThis, "crypto", {
      value: { randomUUID: () => "uuid-test" },
    });
  }
});
beforeEach(() => {
  adjust.mockReset();
  runAction.mockReset();
  mockRefresh.mockReset();
});

function open(props: Partial<Parameters<typeof AdjustCreditsButton>[0]> = {}) {
  render(
    <AdjustCreditsButton
      userId="usr_1"
      target="Klecx account usr_1"
      limit={500}
      dailyLimit={2000}
      balance={100}
      {...props}
    />
  );
  fireEvent.click(screen.getByRole("button", { name: "Adjust credits" }));
}

describe("Step 5.2 — Adjust credits", () => {
  it("adds credits within the limit with a category and a reason", async () => {
    adjust.mockResolvedValue({
      ok: true,
      value: { kind: "done", message: "+200 credits applied." },
    });
    open();
    expect(screen.getByRole("dialog")).toHaveTextContent("Klecx account usr_1");
    const confirm = screen.getByRole("button", { name: "Add credits" });
    fireEvent.change(screen.getByLabelText("Credits"), {
      target: { value: "200" },
    });
    fireEvent.change(screen.getByLabelText(/Reason/), {
      target: { value: "Outage on Tuesday" },
    });
    expect(confirm).toBeDisabled(); // no category yet
    fireEvent.change(screen.getByLabelText("Category"), {
      target: { value: "outage_compensation" },
    });
    fireEvent.click(confirm);
    await waitFor(() => expect(adjust).toHaveBeenCalledTimes(1));
    expect(adjust.mock.calls[0][0]).toMatchObject({
      userId: "usr_1",
      delta: 200,
      category: "outage_compensation",
      reason: "Outage on Tuesday",
      idempotencyKey: expect.any(String),
    });
    expect(await screen.findByRole("status")).toHaveTextContent(
      "+200 credits applied."
    );
  });

  it("says when approval is needed, and won't remove more than the balance", () => {
    open();
    fireEvent.change(screen.getByLabelText("Credits"), {
      target: { value: "600" },
    });
    fireEvent.change(screen.getByLabelText("Category"), {
      target: { value: "lost_payment" },
    });
    expect(screen.getByText(/sent for approval/)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Request approval" })
    ).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText("Remove"));
    fireEvent.change(screen.getByLabelText("Credits"), {
      target: { value: "150" },
    });
    fireEvent.change(screen.getByLabelText(/Reason/), {
      target: { value: "Correction" },
    });
    expect(screen.getByText(/can't remove more/)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Remove credits" })
    ).toBeDisabled();
  });
});

describe("Step 5.2 — Run an approved adjustment", () => {
  it("runs without a reason and shows the result", async () => {
    runAction.mockResolvedValue({
      ok: true,
      value: { kind: "done", message: "+6,000 credits applied (approved)." },
    });
    render(
      <RunAdjustmentButton
        approvalId="appr_1"
        target="Klecx account usr_1"
        change="+6,000 credits, Lost payment"
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Run" }));
    expect(screen.getByRole("dialog")).toHaveTextContent(
      "+6,000 credits, Lost payment"
    );
    fireEvent.click(screen.getAllByRole("button", { name: "Run" }).at(-1)!);
    await waitFor(() => expect(runAction).toHaveBeenCalledWith("appr_1"));
    expect(await screen.findByRole("status")).toHaveTextContent("approved");
  });
});
