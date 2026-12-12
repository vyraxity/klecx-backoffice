/** @jest-environment jsdom */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DeletionActionButton } from "@/components/people/deletion-action-button";
import { deletionAction } from "@/app/(console)/people/deletions/actions";

const mockRefresh = jest.fn();
jest.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mockRefresh, push: jest.fn() }),
  usePathname: () => "/people/deletions",
  useSearchParams: () => new URLSearchParams(),
}));
jest.mock("@/app/(console)/people/deletions/actions", () => ({
  deletionAction: jest.fn(),
}));
jest.mock("@/app/(console)/actions", () => ({
  stepUpAction: jest.fn(async () => ({ ok: true })),
}));

const action = deletionAction as jest.Mock;

beforeAll(() => {
  if (!globalThis.crypto?.randomUUID) {
    Object.defineProperty(globalThis, "crypto", { value: { randomUUID: () => "uuid-test" } });
  }
});
beforeEach(() => {
  action.mockReset();
  mockRefresh.mockReset();
});

describe("Step 4.4 — Deletions and Exports buttons", () => {
  it("Restore needs the identity check and a reason, then shows the result", async () => {
    action.mockResolvedValue({ ok: true, value: { message: "Account restored." } });
    render(<DeletionActionButton kind="restore" userId="usr_1" target="Klecx account usr_1" />);
    fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("Klecx account usr_1");
    const confirm = screen.getAllByRole("button", { name: "Restore" }).at(-1)!;
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: "Changed their mind" } });
    expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByLabelText("How did you verify the person?"), { target: { value: "too short" } });
    expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByLabelText("How did you verify the person?"), {
      target: { value: "Replied from the account's email" },
    });
    fireEvent.click(confirm);
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    expect(action.mock.calls[0][0]).toMatchObject({
      kind: "restore",
      userId: "usr_1",
      reason: "Changed their mind",
      identityCheck: "Replied from the account's email",
      idempotencyKey: expect.any(String),
    });
    expect(await screen.findByRole("status")).toHaveTextContent("Account restored.");
    expect(mockRefresh).toHaveBeenCalled();
  });

  it("Erase now asks to type 'erase'", async () => {
    action.mockResolvedValue({ ok: true, value: { message: "Account erased." } });
    render(<DeletionActionButton kind="erase" userId="usr_1" target="Klecx account usr_1" />);
    fireEvent.click(screen.getByRole("button", { name: "Erase now" }));
    const confirm = screen.getAllByRole("button", { name: "Erase now" }).at(-1)!;
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: "Erasure request" } });
    expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Type/), { target: { value: "erase" } });
    fireEvent.click(confirm);
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    expect(action.mock.calls[0][0]).toMatchObject({ kind: "erase", userId: "usr_1", reason: "Erasure request" });
  });

  it("Re-run sends the export id; a refusal stays in the dialog", async () => {
    action.mockResolvedValue({ ok: false, error: "export_not_failed", message: "Only a failed export can be run again." });
    render(<DeletionActionButton kind="rerun_export" userId="usr_1" exportId="exp_1" target="Export exp_1" />);
    fireEvent.click(screen.getByRole("button", { name: "Re-run" }));
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: "Build failed" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Re-run" }).at(-1)!);
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    expect(action.mock.calls[0][0]).toMatchObject({ kind: "rerun_export", exportId: "exp_1" });
    expect(await screen.findByText("Only a failed export can be run again.")).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});
