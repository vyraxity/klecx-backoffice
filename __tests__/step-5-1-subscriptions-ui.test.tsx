/** @jest-environment jsdom */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SubscriptionActionButton } from "@/components/billing/subscription-action-button";
import { subscriptionAction } from "@/app/(console)/billing/actions";

const mockRefresh = jest.fn();
jest.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mockRefresh, push: jest.fn() }),
  usePathname: () => "/people/u1/billing",
  useSearchParams: () => new URLSearchParams(),
}));
jest.mock("@/app/(console)/billing/actions", () => ({ subscriptionAction: jest.fn() }));
jest.mock("@/app/(console)/actions", () => ({ stepUpAction: jest.fn(async () => ({ ok: true })) }));

const action = subscriptionAction as jest.Mock;
const PLANS = [
  { key: "FREE", credits: 100, members: 0 },
  { key: "LITE", credits: 800, members: 0 },
  { key: "STANDARD", credits: 1800, members: 1 },
  { key: "PRO", credits: 3500, members: 3 },
];

beforeAll(() => {
  if (!globalThis.crypto?.randomUUID) {
    Object.defineProperty(globalThis, "crypto", { value: { randomUUID: () => "uuid-test" } });
  }
});
beforeEach(() => action.mockReset());

describe("Step 5.1 — Billing tab buttons", () => {
  it("Change plan previews the credits and the collaborator limit, then sends the choice", async () => {
    action.mockResolvedValue({ ok: true, value: { message: "Plan changed to Lite (monthly)." } });
    render(
      <SubscriptionActionButton
        kind="change_plan"
        userId="u1"
        subscriptionId="s1"
        target="Klecx account u1"
        current={{ plan: "STANDARD", interval: "month" }}
        balance={{ planBalance: 300, topupBalance: 50 }}
        plans={PLANS}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Change plan" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("Downgrade or shorter period: Standard (monthly) → Lite (monthly). Collaborator limit 1 → 0.");
    fireEvent.click(screen.getByLabelText(/Set the plan balance/));
    expect(screen.getByRole("dialog")).toHaveTextContent("Credits after: plan 800, top-up 50 (+500).");
    fireEvent.click(screen.getByLabelText("Add or remove credits"));
    fireEvent.change(screen.getByPlaceholderText("e.g. 200 or -200"), { target: { value: "-400" } });
    expect(screen.getByRole("dialog")).toHaveTextContent("That removes more credits than the person has.");
    const confirm = screen.getAllByRole("button", { name: "Change plan" }).at(-1)!;
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: "moving down at their request" } });
    expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByPlaceholderText("e.g. 200 or -200"), { target: { value: "-100" } });
    fireEvent.click(screen.getByLabelText(/Add the difference to the next invoice/));
    fireEvent.click(confirm);
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    expect(action.mock.calls[0][0]).toMatchObject({
      kind: "change_plan",
      userId: "u1",
      subscriptionId: "s1",
      plan: "LITE",
      interval: "month",
      proration: "charge_next_invoice",
      creditsAction: { adjust: -100 },
      reason: "moving down at their request",
    });
    expect(await screen.findByRole("status")).toHaveTextContent("Plan changed to Lite");
  });

  it("Cancel now needs the typed phrase", async () => {
    action.mockResolvedValue({ ok: true, value: { message: "Cancelled now." } });
    render(<SubscriptionActionButton kind="cancel_now" userId="u1" subscriptionId="s1" target="Klecx account u1" />);
    fireEvent.click(screen.getByRole("button", { name: "Cancel now" }));
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: "fraud confirmed" } });
    const confirm = screen.getAllByRole("button", { name: "Cancel now" }).at(-1)!;
    expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/cancel now/i, { selector: "input:not([name])" }), { target: { value: "cancel now" } });
    fireEvent.click(confirm);
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    expect(action.mock.calls[0][0]).toMatchObject({ kind: "cancel", when: "now" });
  });

  it("Record refund approval sends cents and the note", async () => {
    action.mockResolvedValue({ ok: true, value: { message: "Recorded." } });
    render(<SubscriptionActionButton kind="refund_approval" userId="u1" subscriptionId="s1" target="Klecx account u1" />);
    fireEvent.click(screen.getByRole("button", { name: "Record refund approval" }));
    fireEvent.change(screen.getByLabelText("Amount (USD)"), { target: { value: "4.99" } });
    fireEvent.change(screen.getByLabelText("Note"), { target: { value: "first purchase, 2 % used" } });
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: "policy met" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Record refund approval" }).at(-1)!);
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    expect(action.mock.calls[0][0]).toMatchObject({ kind: "refund_approval", amountCents: 499, note: "first purchase, 2 % used" });
  });
});
