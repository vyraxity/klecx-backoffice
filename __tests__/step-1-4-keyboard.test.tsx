/** @jest-environment jsdom */
import { useState } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { ConfirmDialog } from "@/components/shared";
import { AdminMenu } from "@/components/layout/admin-menu";

/**
 * Step 1.4 review: keyboard behaviour of the shared modal and the admin menu
 * (focus moves in, stays in, Escape closes, focus returns to the opener).
 */

function Harness({ onConfirm }: { onConfirm: (r: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Disable the account"
        target="ada@example.com"
        effect="They can no longer sign in."
        onConfirm={onConfirm}
      />
    </>
  );
}

describe("<ConfirmDialog> keyboard", () => {
  it("focuses the reason, keeps Tab inside, closes on Escape and gives focus back", () => {
    render(<Harness onConfirm={jest.fn()} />);
    const opener = screen.getByRole("button", { name: "Open" });
    opener.focus();
    fireEvent.click(opener);

    const reason = screen.getByLabelText(/Reason/);
    expect(document.activeElement).toBe(reason);

    // Shift+Tab from the first control wraps to the last one inside the dialog.
    const close = screen.getByRole("button", { name: "Close dialog" });
    close.focus();
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(
      true
    );
    expect(document.activeElement).not.toBe(close);

    // Escape works wherever focus is in the dialog.
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("starts empty when opened again", () => {
    render(<Harness onConfirm={jest.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    fireEvent.change(screen.getByLabelText(/Reason/), {
      target: { value: "old reason" },
    });
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(screen.getByLabelText(/Reason/)).toHaveValue("");
  });

  it("leaves keys to a modal opened above it (the step-up dialog)", () => {
    function WithStepUp() {
      const [open, setOpen] = useState(true);
      return (
        <>
          <ConfirmDialog
            open={open}
            onOpenChange={setOpen}
            title="Disable"
            target="x"
            effect="y"
            onConfirm={jest.fn()}
          />
          <div role="dialog" aria-modal="true" aria-label="Confirm it's you">
            <input aria-label="Code" />
          </div>
        </>
      );
    }
    render(<WithStepUp />);
    const code = screen.getByLabelText("Code");
    act(() => code.focus());
    fireEvent.keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(code);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.getByRole("dialog", { name: "Disable" })).toBeInTheDocument();
  });
});

describe("<AdminMenu> keyboard", () => {
  it("opens with focus on the first item, moves with arrows, Escape returns to the button", () => {
    render(
      <AdminMenu
        admin={{
          name: "Ada Lovelace",
          email: "ada@example.com",
          roles: ["Owner"],
        }}
        signOutAction={async () => {}}
      />
    );
    const trigger = screen.getByRole("button", { name: /Ada/ });
    trigger.focus();
    fireEvent.click(trigger);
    expect(document.activeElement).toHaveTextContent("Profile");
    fireEvent.keyDown(document, { key: "ArrowDown" });
    expect(document.activeElement).toHaveTextContent("Two-factor");
    fireEvent.keyDown(document, { key: "End" });
    expect(document.activeElement).toHaveTextContent("Sign out");
    fireEvent.keyDown(document, { key: "ArrowDown" });
    expect(document.activeElement).toHaveTextContent("Profile");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});
