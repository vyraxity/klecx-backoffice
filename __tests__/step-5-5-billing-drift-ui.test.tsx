/** @jest-environment jsdom */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DriftActionButton } from "@/components/billing/drift-action-button";
import { billingDriftAction } from "@/app/(console)/billing/drift/actions";

jest.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: jest.fn(), push: jest.fn() }),
  usePathname: () => "/billing/drift",
  useSearchParams: () => new URLSearchParams(),
}));
jest.mock("@/app/(console)/billing/drift/actions", () => ({ billingDriftAction: jest.fn() }));
jest.mock("@/app/(console)/actions", () => ({ stepUpAction: jest.fn(async () => ({ ok: true })) }));

const action = billingDriftAction as jest.Mock;

beforeAll(() => {
  if (!globalThis.crypto?.randomUUID) {
    Object.defineProperty(globalThis, "crypto", { value: { randomUUID: () => "uuid-test" } });
  }
});
beforeEach(() => action.mockReset());

describe("Step 5.5 — Drift page buttons", () => {
  it("Re-sync says it adds no credits, needs a reason and sends the drift", async () => {
    action.mockResolvedValue({ ok: true, value: { message: "Re-synced from Creem." } });
    render(<DriftActionButton kind="resync" driftId="d1" userId="u1" target="Klecx account u1" />);
    fireEvent.click(screen.getByRole("button", { name: "Re-sync from Creem" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("No credits are added or removed");
    const confirm = screen.getAllByRole("button", { name: "Re-sync from Creem" }).at(-1)!;
    expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: "missed webhook" } });
    fireEvent.click(confirm);
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    expect(action.mock.calls[0][0]).toMatchObject({ kind: "resync", driftId: "d1", userId: "u1", reason: "missed webhook" });
    expect(await screen.findByRole("status")).toHaveTextContent("Re-synced from Creem.");
  });

  it("Dismiss shows Klecx's refusal in the dialog", async () => {
    action.mockResolvedValue({ ok: false, error: "drift_resolved", message: "This drift is already resolved" });
    render(<DriftActionButton kind="dismiss" driftId="d1" userId="u1" target="Klecx account u1" />);
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: "fixed in Creem" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Dismiss" }).at(-1)!);
    expect(await screen.findByText(/already resolved/)).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});
