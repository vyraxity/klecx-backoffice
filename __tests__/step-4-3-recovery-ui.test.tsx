/** @jest-environment jsdom */
import { fireEvent, render, screen } from "@testing-library/react";
import { RecoveryForms, RECOVERY_CHECKLIST } from "@/components/people/recovery-forms";
import { removeSignInMethodAction } from "@/app/(console)/people/[userId]/recovery-actions";

jest.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: jest.fn(), push: jest.fn() }),
}));
jest.mock("@/app/(console)/people/[userId]/recovery-actions", () => ({
  changeEmailAction: jest.fn(async () => ({ ok: true, value: {} })),
  sendPasswordLinkAction: jest.fn(async () => ({ ok: true, value: {} })),
  removeSignInMethodAction: jest.fn(async () => ({ ok: true, value: {} })),
}));
jest.mock("@/app/(console)/actions", () => ({ stepUpAction: jest.fn(async () => ({ ok: true })) }));

beforeAll(() => {
  if (!globalThis.crypto?.randomUUID)
    Object.defineProperty(globalThis, "crypto", { value: { randomUUID: () => "uuid-test" } });
});

function tickAll() {
  for (const box of screen.getAllByRole("checkbox").slice(0, RECOVERY_CHECKLIST.length)) fireEvent.click(box);
}

describe("Step 4.3 — Recovery panel", () => {
  it("keeps every action disabled until the checklist is ticked and a note written", () => {
    render(<RecoveryForms userId="u1" targetLabel="a@example.com (u1)" methods={["credential", "google"]} deleted={false} />);
    const change = screen.getByRole("button", { name: "Change email…" });
    const link = screen.getByRole("button", { name: "Send set-password link…" });
    expect(change).toBeDisabled();
    expect(link).toBeDisabled();
    tickAll();
    expect(link).toBeEnabled();
    fireEvent.change(screen.getByLabelText("New email address"), { target: { value: "n@example.com" } });
    expect(change).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Identity-check note/), { target: { value: "Confirmed plan and payment date" } });
    expect(change).toBeEnabled();
  });

  it("removing the only method always sends a set-password link", async () => {
    render(<RecoveryForms userId="u1" targetLabel="u1" methods={["google"]} deleted={false} />);
    tickAll();
    fireEvent.change(screen.getByLabelText(/Identity-check note/), { target: { value: "Confirmed plan and payment date" } });
    const linkBox = screen.getByRole("checkbox", { name: /Also send a set-password link/ });
    expect(linkBox).toBeChecked();
    expect(linkBox).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Remove sign-in method…" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("A set-password link is emailed first");
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: "lost Google account" } });
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    await screen.findByRole("status");
    expect(removeSignInMethodAction).toHaveBeenCalledWith(
      "u1",
      expect.objectContaining({ provider: "google", sendPasswordLink: true, reason: "lost Google account" })
    );
  });

  it("says a deleted account must be restored first", () => {
    render(<RecoveryForms userId="u1" targetLabel="u1" methods={[]} deleted />);
    expect(screen.getByText(/This account is deleted/)).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
