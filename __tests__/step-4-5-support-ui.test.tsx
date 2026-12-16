/** @jest-environment jsdom */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { TicketStatusForm } from "@/components/support/ticket-status-form";
import { setTicketStatusAction } from "@/app/(console)/support/[ticketId]/actions";

jest.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: jest.fn(), push: jest.fn() }),
}));
jest.mock("@/app/(console)/support/[ticketId]/actions", () => ({
  setTicketStatusAction: jest.fn(async (_id: string, input: { status: string }) => ({
    ok: true,
    value: { id: "t1", status: input.status, previousStatus: "OPEN", changed: true },
  })),
  addTicketNoteAction: jest.fn(),
  editTicketNoteAction: jest.fn(),
}));
jest.mock("@/app/(console)/actions", () => ({ stepUpAction: jest.fn(async () => ({ ok: true })) }));

beforeAll(() => {
  if (!globalThis.crypto?.randomUUID)
    Object.defineProperty(globalThis, "crypto", { value: { randomUUID: () => "uuid-test" } });
});

describe("Step 4.5 — ticket status form", () => {
  it("enables Save only for another status, sends it with an idempotency key and confirms", async () => {
    render(<TicketStatusForm ticketId="t1" status="OPEN" />);
    const save = screen.getByRole("button", { name: "Save status" });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "RESOLVED" } });
    expect(save).toBeEnabled();
    await act(async () => {
      fireEvent.click(save);
    });
    const mock = setTicketStatusAction as jest.Mock;
    expect(mock).toHaveBeenCalledWith("t1", { status: "RESOLVED", idempotencyKey: expect.any(String) });
    expect(await screen.findByRole("status")).toHaveTextContent("Status set to Resolved.");
  });
});
